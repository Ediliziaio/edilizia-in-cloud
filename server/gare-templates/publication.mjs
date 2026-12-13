import { createHash } from 'node:crypto';
import { stableJson } from '../gare-preparation/data.mjs';

const bucketName = 'gare-private';

async function discard(service, paths) {
  const bucket = service.storage.from(bucketName);
  for (let offset = 0; offset < paths.length; offset += 100) {
    const batch = paths.slice(offset, offset + 100);
    let removed = false;
    for (let attempt = 0; attempt < 2 && !removed; attempt += 1) {
      try {
        const {error} = await bucket.remove(batch);
        removed = !error;
      } catch {
        // A failed cleanup may itself be a transient transport error.
      }
    }
    if (!removed) console.warn('Pulizia dei file temporanei del modulo non completata');
  }
}

function databaseRejected(code) {
  if (/^PGRST20[234]$/.test(code)) return true;
  return /^[A-Z0-9]{5}$/.test(code) && !/^(08|57P0[12]|40003)/.test(code);
}

function publicationError(message, status) {
  return Object.assign(Error(message), {status});
}

async function knownRpcResult(service, name, args) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await service.rpc(name, args);
      if (response && !response.error) return response;
      if (response?.error && databaseRejected(response.error.code || '')) return attempt === 0 ? response : null;
    } catch {
      // Either call may have reached the database. Reuse the same attempt ID.
    }
  }
  return null;
}

function rejected(error) {
  const code = error.code || '';
  return publicationError(error.message, /^PT4\d{2}$/.test(code) ? Number(code.slice(2)) : 400);
}

export async function publishTemplateDraft(ctx, service, contract, expectedRevision, document, bindings, files) {
  const intention = {
    original:contract.source_sha256, category:document.category, signature_required:document.signature_required,
    preview_available:!!document.preview_path, snapshot:document.generation_snapshot, bindings,
  };
  const intentionHash = createHash('sha256').update(stableJson(intention)).digest('hex');
  const request = {
    p_cid:ctx.companyId, p_actor_id:ctx.userId, p_contract_id:contract.id, p_expected_revision:expectedRevision,
    p_document:document,
  };
  const staged = await knownRpcResult(service, 'gare_stage_template_draft', {...request,p_intention_hash:intentionHash});
  if (!staged) throw publicationError('Preparazione del salvataggio interrotta: riprova dal fascicolo.', 503);
  if (staged.error) throw rejected(staged.error);

  const bucket = ctx.client.storage.from(bucketName);
  const attemptedPaths = [];
  try {
    for (const {path, contents, contentType} of files) {
      attemptedPaths.push(path);
      const {error} = await bucket.upload(path, contents, {contentType, upsert:false});
      if (error) throw Error(error.message);
    }
  } catch (error) {
    await discard(service, attemptedPaths);
    throw error;
  }

  const publication = await knownRpcResult(service, 'gare_publish_template_draft', {...request,p_bindings:bindings});
  if (publication?.data?.document) {
    await discard(service, publication.data.discard_paths || []);
    return publication.data;
  }
  if (publication?.error) {
    await discard(service, attemptedPaths);
    throw rejected(publication.error);
  }

  // This lookup can prove a commit. Absence does not rule out an in-flight write.
  try {
    const {data} = await ctx.client.from('gare_documents').select('*')
      .eq('company_id',ctx.companyId).eq('id',document.id)
      .eq('template_contract_id',contract.id).eq('storage_path',document.storage_path).maybeSingle();
    if (data) return {document:data,reused:false,contract_revision:data.generation_snapshot.contract_revision+1};
  } catch {
    // A later retry can reconcile the persisted attempt.
  }
  throw publicationError('Salvataggio da verificare: riapri il fascicolo e, se la bozza manca, riprova.', 503);
}
