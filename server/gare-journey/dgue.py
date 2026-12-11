"""Offline, bounded UBL Request reader and draft Response compiler.
XSD validation is structural. No claim of Italian taxonomy, portal or declaration certification.
"""
import sys,json,base64,uuid,copy,re,datetime
from pathlib import Path
from lxml import etree as E
CBC='urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2'
CAC='urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2'
ROOT='urn:oasis:names:specification:ubl:schema:xsd:QualificationApplication'
NS={'cbc':CBC,'cac':CAC}
from dgue_values import SUPPORTED,scalar,blank,active,checked,append_value,append_evidence
def text(n,p):return (n.findtext(p,namespaces=NS) or '').strip()
def instruction(prop):
 parts=[text(prop,'cbc:Description') or text(prop,'cbc:Name')]
 labels={'ExpectedAmount':'Importo richiesto','ExpectedValueNumeric':'Valore richiesto','ExpectedCode':'Codice richiesto','ExpectedID':'Riferimento richiesto','ValueUnitCode':'Unità','MinimumAmount':'Importo minimo','MaximumAmount':'Importo massimo'}
 for node in prop:
  local=E.QName(node).localname
  if local in labels and node.text and node.text.strip():parts.append(labels[local]+': '+node.text.strip()+(' '+node.get('currencyID') if node.get('currencyID') else ''))
 return ' · '.join(filter(None,parts))

def schema(version,kind):
 parser=E.XMLParser(resolve_entities=False,no_network=True,load_dtd=False)
 return E.XMLSchema(E.parse(str(Path(__file__).parent/'schemas'/version/'maindoc'/f'UBL-QualificationApplication{kind}-{version}.xsd'),parser))
def criterion_groups(criterion):
 return criterion.findall('.//cac:TenderingCriterionPropertyGroup',NS)+criterion.findall('.//cac:SubsidiaryTenderingCriterionPropertyGroup',NS)
def indexed_groups(root):
 return {f'g:{ci}:{gi}':node for ci,criterion in enumerate(root.findall('cac:TenderingCriterion',NS)) for gi,node in enumerate(criterion_groups(criterion))}
def inspect(raw):
 if len(raw)>10_000_000:raise ValueError('Request troppo estesa: massimo 10 MB')
 if re.search(br'<!DOCTYPE|<!ENTITY',raw,re.I):raise ValueError('DTD ed entità esterne non ammessi')
 root=E.fromstring(raw,E.XMLParser(resolve_entities=False,no_network=True,load_dtd=False,huge_tree=False))
 if root.tag!='{'+ROOT+'Request-2}QualificationApplicationRequest':raise ValueError('Il file non è una QualificationApplicationRequest UBL')
 version=text(root,'cbc:UBLVersionID'); profile=' · '.join(filter(None,[text(root,'cbc:CustomizationID'),text(root,'cbc:ProfileID'),text(root,'cbc:ProfileExecutionID')])) or 'Profilo non dichiarato'
 warnings=[];valid=False
 if version in('2.2','2.3'):
  xsd=schema(version,'Request');valid=xsd.validate(root)
  if not valid:warnings.append('Request non valida rispetto allo XSD UBL '+version+': '+str(xsd.error_log.last_error.message)[:350])
 else:warnings.append('Versione UBL non supportata per la generazione: disponibile questionario di lavoro.')
 questions=[];groups=[];seen=set();ambiguous=False
 for ci,criterion in enumerate(root.findall('cac:TenderingCriterion',NS)):
  label=text(criterion,'cbc:Name') or text(criterion,'cbc:Description')
  criterion_id=text(criterion,'cbc:ID');criterion_type=text(criterion,'cbc:CriterionTypeCode')
  group_nodes=criterion_groups(criterion)
  group_keys={node:f'g:{ci}:{gi}' for gi,node in enumerate(group_nodes)}
  for node,key in group_keys.items():
   direct=[text(x,'cbc:ID') for x in node.findall('.//cac:TenderingCriterionProperty',NS) if text(x,'cbc:TypeCode')=='QUESTION']
   own=[x for x in node.findall('cac:TenderingCriterionProperty',NS) if text(x,'cbc:TypeCode')=='QUESTION']
   repeat_domain=criterion_type.startswith('CRITERION.SELECTION.') or criterion_type in ('CRITERION.OTHER.EO_DATA.RELIES_ON_OTHER_CAPACITIES','CRITERION.OTHER.EO_DATA.SUBCONTRACTS_WITH_THIRD_PARTIES')
   groups.append({'key':key,'id':text(node,'cbc:ID'),'criterion_id':criterion_id,'criterion':label,'question_ids':direct,'repeatable':bool(repeat_domain and own and any(text(x,'cbc:ValueDataTypeCode') not in ('INDICATOR','NONE') for x in own)),'instructions':list(dict.fromkeys(instruction(x) for ancestor in [node,*node.iterancestors()] if ancestor is not criterion and criterion in ancestor.iterancestors() for x in ancestor.findall('cac:TenderingCriterionProperty',NS) if text(x,'cbc:TypeCode')!='QUESTION' and instruction(x)))})
  for prop in criterion.findall('.//cac:TenderingCriterionProperty',NS):
   if text(prop,'cbc:TypeCode')!='QUESTION':continue
   qid=text(prop,'cbc:ID');kind=text(prop,'cbc:ValueDataTypeCode');conditions=[]
   for group in prop.iterancestors():
    when=text(group,'cbc:PropertyGroupTypeCode')
    if when not in('ONTRUE','ONFALSE'):continue
    parent=group.getparent()
    parents=[x for x in parent.findall('cac:TenderingCriterionProperty',NS) if text(x,'cbc:TypeCode')=='QUESTION' and text(x,'cbc:ValueDataTypeCode')=='INDICATOR'] if parent is not None else []
    if len(parents)!=1:ambiguous=True
    else:conditions.append({'id':text(parents[0],'cbc:ID'),'value':'true' if when=='ONTRUE' else 'false'})
   if not qid or qid in seen:raise ValueError('Identificativi delle domande mancanti o duplicati')
   seen.add(qid)
   questions.append({'criterion_description':text(criterion,'cbc:Description'),'criterion_id':criterion_id,'group_key':group_keys.get(prop.getparent(),''),'id_attributes':dict(prop.find('cbc:ID',NS).attrib),'id':qid,'label':text(prop,'cbc:Description') or text(prop,'cbc:Name') or qid,'criterion':label,'type':kind,'supported':kind in SUPPORTED,'conditions':conditions,'condition':' e '.join(c['id']+' = '+c['value'] for c in conditions)})
 labels={q['id']:q['criterion']+' · '+q['label'] for q in questions}
 for q in questions:q['condition']=' e '.join(labels.get(c['id'],c['id'])+' = '+('Sì' if c['value']=='true' else 'No') for c in q['conditions'])
 if len(questions)>1000:raise ValueError('Massimo 1000 domande per Request')
 unsupported=sorted({q['type'] for q in questions if not q['supported']})
 if unsupported:warnings.append('Tipi da compilare sul servizio del portale: '+', '.join(unsupported)+'. Si può esportare un questionario di lavoro, non una Response completa.')
 if ambiguous:warnings.append('Condizioni o gruppi ripetibili non interpretabili automaticamente: percorso manuale richiesto.')
 if root.find('.//{urn:oasis:names:specification:ubl:schema:xsd:CommonExtensionComponents-2}UBLExtensions') is not None:
  warnings.append('Estensioni della Request: compatibilità da verificare nel servizio del portale.');ambiguous=True
 if not questions:warnings.append('La Request non contiene domande riconosciute. Non si genera una Response vuota.')
 warnings.append('Il controllo XSD verifica la struttura UBL. Tassonomia italiana, codici specifici e regole del portale non sono certificati: revisionare sul servizio DGUE della procedura.')
 meta={'request_id':text(root,'cbc:ID'),'profile':profile,'ubl_version':version,'questions':questions,'warnings':warnings,'request_xsd':valid,'can_generate':bool(valid and questions and not unsupported and not ambiguous),'groups':groups,'compiler_revision':3,'lots':[{'id':text(l,'cbc:ID'),'label':text(l,'cbc:ID')} for l in root.findall('cac:ProcurementProjectLot',NS)]}
 return root,meta

def size_list_version(root):
 customization=root.find('cbc:CustomizationID',NS)
 return customization.get('schemeVersionID','') if customization is not None else ''

def scope_errors(root,meta,input):
 answers=input.get('answers',{});chosen=input.get('lots',[]);lot_ids={lot['id'] for lot in meta['lots']}
 identity=input.get('identity',{});working_only=input.get('working_only')
 errors=[]
 if not working_only:
  if any(not identity.get(k,'').strip() for k in ('name','tax_id','signer')):
   errors.append(('identity','Completare identità dell’operatore e dichiarante'))
  if not re.fullmatch('[A-Z]{2,3}',identity.get('country','')):
   errors.append(('country','Codice paese da verificare nelle istruzioni'))
 company_size=identity.get('company_size','')
 if company_size not in ('','MICRO','SMALL','MEDIUM','SME','LARGE'):
  errors.append(('company_size','Dimensione aziendale non riconosciuta'))
 elif company_size and not working_only and meta['can_generate'] and size_list_version(root) not in ('2.1.1','3.3.0'):
  errors.append(('company_size','Verificare la dimensione aziendale sul servizio DGUE: versione dell’elenco non riconosciuta'))
 if set(answers)-{q['id'] for q in meta['questions']}:
  errors.append(('answers','Risposta per una domanda non presente nella Request'))
 if len(set(chosen))!=len(chosen) or set(chosen)-lot_ids or lot_ids and not chosen and not working_only:
  errors.append(('lots','Confermare i lotti effettivi della Request'))
 return errors

def checked_questions(root,meta,input):
 answers=input.get('answers',{});chosen=input.get('lots',[])
 questions={q['id']:q for q in meta['questions']}
 items=[];validated=[];repeated=[]
 def record_error(id,message):
  items.append({'id':id,'state':'invalid','error':message})
 def check(q,context,group=None,occurrence=None):
  qid=q['id'];applicable=active(q,context);value=None;error=None
  state='inactive' if applicable is False else 'pending' if applicable is None else 'complete'
  if applicable is None:error='Condizione ancora da risolvere'
  if applicable is True:
   try:value=checked(q,context.get(qid),chosen)
   except ValueError as exc:state='invalid';error=str(exc)
  item={'id':qid,'state':state,'error':error}
  if group is not None:
   item.update(id=f'{group}:{occurrence}:{qid}',question_id=qid,repeat_group=group,occurrence=occurrence)
  items.append(item)
  if state=='complete':validated.append((q,value,group,occurrence))
 for key,message in scope_errors(root,meta,input):record_error(f'scope:{key}',message)
 for q in meta['questions']:check(q,answers)
 repetitions=input.get('repetitions',{})
 if not isinstance(repetitions,dict) or len(repetitions)>100:
  record_error('repetitions','Gruppi ripetuti non validi')
  return items,validated,repeated
 groups={group['key']:group for group in meta['groups'] if group['repeatable']}
 count=len(questions)
 for key,instances in repetitions.items():
  group=groups.get(key)
  if group is None or not isinstance(instances,list) or len(instances)>20:
   record_error(key,'Gruppo non ripetibile o troppe ripetizioni')
   continue
  qids=set(group['question_ids'])
  count+=len(instances)*len(qids)
  if count>3000:
   record_error(key,'Massimo 3000 risposte comprese le ripetizioni')
   break
  outside={qid:value for qid,value in answers.items() if qid not in qids}
  for occurrence,instance in enumerate(instances,1):
   if not isinstance(instance,dict) or set(instance)-qids:
    record_error(f'{key}:{occurrence}','Domanda estranea al gruppo ripetuto')
    continue
   repeated.append((key,occurrence))
   context={**outside,**instance}
   for qid in group['question_ids']:check(questions[qid],context,key,occurrence)
 return items,validated,repeated

def compile_request(raw,input):
 root,meta=inspect(raw);answers=input.get('answers',{});identity=input.get('identity',{})
 if input.get('confirmed') is not True:raise ValueError('Confermare le dichiarazioni')
 company_size=identity.get('company_size','')
 chosen=input.get('lots',[])
 if input.get('working_only') or not meta['can_generate']:
  for _,message in scope_errors(root,meta,input):raise ValueError(message)
  questionnaire={'kind':'questionario_di_lavoro_NON_Response_DGUE','request':meta,'identity':identity,'lots':chosen,'answers':answers,'repetitions':input.get('repetitions',{})}
  scope_hash=input.get('questionnaire_scope_hash')
  if scope_hash:questionnaire['request_scope_hash']=scope_hash
  content=base64.b64encode(json.dumps(questionnaire,ensure_ascii=False,indent=2,sort_keys=bool(scope_hash)).encode()).decode()
  return {'name':'QUESTIONARIO_DGUE_DA_COMPLETARE.json','content_base64':content,'validation':{'xsd':False,'business_rules':'Questionario di lavoro: usare il servizio DGUE della procedura'},'unresolved':max(1,sum(active(q,answers) is not False and blank(answers.get(q['id'])) for q in meta['questions']))}
 items,validated,repeated=checked_questions(root,meta,input)
 labels={q['id']:q['label'] for q in meta['questions']}
 for item in items:
  if item['state'] not in ('invalid','pending'):continue
  label=labels.get(item.get('question_id',item['id']))
  detail=f': {label}' if label else ''
  if item.get('occurrence'):detail+=f' · ripetizione {item["occurrence"]}'
  raise ValueError(item['error']+detail)
 result=E.Element('{'+ROOT+'Response-2}QualificationApplicationResponse',nsmap={None:ROOT+'Response-2','cbc':CBC,'cac':CAC})
 def add(parent,namespace,name,value,**attrs):
  e=E.SubElement(parent,'{'+namespace+'}'+name,**attrs);e.text=value;return e
 technical_attrs={'schemeAgencyID':'EIC-LOCAL'} if any(q.get('id_attributes',{}).get('schemeVersionID') in ('2.1.1','3.3.0') for q in meta['questions']) else {}
 # Copy compatible original headers and procurement scope, preserve all criteria.
 for key in('UBLVersionID','CustomizationID','ProfileID','ProfileExecutionID'):
  n=root.find('cbc:'+key,NS)
  if n is not None:
   copied=copy.deepcopy(n)
   if key=='CustomizationID':copied.text=(copied.text or '').replace(':biitrdm070:',':biitrdm092:')
   result.append(copied)
 add(result,CBC,'ID','EIC-RESPONSE-'+str(uuid.uuid4()),**technical_attrs);add(result,CBC,'CopyIndicator','false');add(result,CBC,'UUID',str(uuid.uuid4()),**technical_attrs)
 n=root.find('cbc:ContractFolderID',NS)
 if n is None:raise ValueError('Riferimento della procedura assente')
 result.append(copy.deepcopy(n));add(result,CBC,'IssueDate',datetime.date.today().isoformat())
 if input.get('group_name'):add(result,CBC,'EconomicOperatorGroupName',input['group_name'])
 for key in('VersionID','ProcedureCode','QualificationApplicationTypeCode'):
  n=root.find('cbc:'+key,NS)
  if n is not None:result.append(copy.deepcopy(n))
 add(result,CBC,'Note','BOZZA da revisionare sul servizio DGUE della procedura. Dichiarante: '+identity['signer'])
 for n in root.findall('cac:ContractingParty',NS):result.append(copy.deepcopy(n))
 operator=E.SubElement(result,'{'+CAC+'}EconomicOperatorParty')
 if input.get('operator_role_code'):
  role=E.SubElement(operator,'{'+CAC+'}EconomicOperatorRole');role_version=next((n.get('listVersionID') for n in root.findall('.//cbc:CriterionTypeCode',NS) if n.get('listVersionID') in ('2.1.1','3.3.0')),meta.get('ubl_version',''))
  add(role,CBC,'RoleCode',input['operator_role_code'],listID='EORoleType',listAgencyID='EU-COM-GROW',listVersionID=role_version)
 party=E.SubElement(operator,'{'+CAC+'}Party')
 if company_size:
  add(party,CBC,'IndustryClassificationCode',company_size,listID='EOIndustryClassificationCode',listAgencyID='EU-COM-GROW',listVersionID=size_list_version(root))
 ident=E.SubElement(party,'{'+CAC+'}PartyIdentification');add(ident,CBC,'ID',identity['tax_id'],**technical_attrs)
 name=E.SubElement(party,'{'+CAC+'}PartyName');add(name,CBC,'Name',identity['name'])
 address=E.SubElement(party,'{'+CAC+'}PostalAddress');country=E.SubElement(address,'{'+CAC+'}Country')
 country_source=next((n for n in root.findall('.//cac:Country/cbc:IdentificationCode',NS) if (n.text or '').strip()==identity['country']),None)
 country_attrs={k:v for k,v in country_source.attrib.items() if k in ('listID','listAgencyID','listVersionID','listAgencyName')} if country_source is not None else {}
 add(country,CBC,'IdentificationCode',identity['country'],**country_attrs)
 contact=E.SubElement(party,'{'+CAC+'}Contact');add(contact,CBC,'Name',identity['signer'])
 for n in root.findall('cac:ProcurementProject',NS):result.append(copy.deepcopy(n))
 for n in root.findall('cac:ProcurementProjectLot',NS):
  if text(n,'cbc:ID') in chosen:result.append(copy.deepcopy(n))
 for n in root.findall('cac:TenderingCriterion',NS):result.append(copy.deepcopy(n))
 # Each repeat starts from the Request so a child repeat cannot be included
 # accidentally when its parent is also repeated.
 source_groups=indexed_groups(root)
 last_group=indexed_groups(result)
 links={}
 clone_bytes=0
 for key,occurrence in repeated:
  original=source_groups[key]
  clone_bytes+=len(E.tostring(original))
  if clone_bytes>5_000_000:raise ValueError('Gruppi aggiuntivi troppo estesi: ridurre le ripetizioni')
  cloned=copy.deepcopy(original);last_group[key].addnext(cloned);last_group[key]=cloned
  for group in [cloned,*criterion_groups(cloned)]:group.find('cbc:ID',NS).text=str(uuid.uuid4())
  for prop in cloned.findall('.//cac:TenderingCriterionProperty',NS):
   node=prop.find('cbc:ID',NS)
   if node is None:continue
   old_id=text(prop,'cbc:ID');node.text=str(uuid.uuid4())
   links[key,occurrence,old_id]=node.text
 evidences=[]
 lot_attributes={text(n,'cbc:ID'):dict(n.find('cbc:ID',NS).attrib) for n in root.findall('cac:ProcurementProjectLot',NS)}
 for q,value,key,occurrence in validated:
  property_id=q['id'] if key is None else links[key,occurrence,q['id']]
  response=E.SubElement(result,'{'+CAC+'}TenderingCriterionResponse');add(response,CBC,'ID',str(uuid.uuid4()),**technical_attrs);add(response,CBC,'ValidatedCriterionPropertyID',property_id,**q.get('id_attributes',{}))
  append_value(response,{**q,'lot_attributes':lot_attributes},value,evidences)
 for n in root.findall('cac:AdditionalDocumentReference',NS):result.append(copy.deepcopy(n))
 ref=E.SubElement(result,'{'+CAC+'}AdditionalDocumentReference');add(ref,CBC,'ID',meta['request_id'],**dict(root.find('cbc:ID',NS).attrib))
 customization=root.find('cbc:CustomizationID',NS)
 if customization is not None and customization.get('schemeVersionID')=='2.1.1':
  add(ref,CBC,'DocumentTypeCode','ESPD_REQUEST',listID='DocRefContentType',listAgencyID='EU-COM-GROW',listVersionID='2.1.1')
 add(ref,CBC,'DocumentDescription','Request originale della procedura')
 append_evidence(result,evidences)
 xsd=schema(meta['ubl_version'],'Response')
 if not xsd.validate(result):raise ValueError('Response non valida XSD: '+str(xsd.error_log.last_error.message)[:500])
 output=E.tostring(result,xml_declaration=True,encoding='UTF-8',pretty_print=True)
 if len(output)>5_000_000:raise ValueError('Response troppo estesa per il compilatore locale')
 return {'name':'BOZZA_DGUE_Response.xml','content_base64':base64.b64encode(output).decode(),'validation':{'xsd':True,'business_rules':'Controllati ID, collegamenti Request/Response, lotti, valori tipizzati, periodi, prove e gruppi ripetuti. Tassonomia italiana e regole del portale da verificare.'},'unresolved':1}

def validate_answers(root,meta,input):
 items,_,_=checked_questions(root,meta,input)
 return {'items':items,'complete':sum(i['state']=='complete' for i in items),'inactive':sum(i['state']=='inactive' for i in items),'pending':sum(i['state'] in ('pending','invalid') for i in items),'can_compile':not input.get('working_only') and meta['can_generate'] and all(i['state'] in ('complete','inactive') for i in items)}

def main():
 body=json.load(sys.stdin);raw=Path(body['source']).read_bytes()
 if body['operation']=='inspect':_,meta=inspect(raw);print(json.dumps(meta,ensure_ascii=False))
 elif body['operation']=='check':root,meta=inspect(raw);print(json.dumps(validate_answers(root,meta,body),ensure_ascii=False))
 else:print(json.dumps(compile_request(raw,body),ensure_ascii=False))
if __name__=='__main__':
 try:main()
 except Exception as e:print(str(e),file=sys.stderr);sys.exit(1)
