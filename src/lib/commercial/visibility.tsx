import {forwardRef,useContext,type ComponentPropsWithoutRef} from 'react';
import {CommercialAccessVisibility} from './visibilityContext';
export const CommercialPortalConcealment=forwardRef<HTMLDivElement,ComponentPropsWithoutRef<'div'>>(function CommercialPortalConcealment({children,style,hidden,'aria-hidden':ariaHidden,...props},forwardedRef){
 const concealed=useContext(CommercialAccessVisibility);
 return <div {...props} data-commercial-portal="" ref={node=>{
  if(node)node.inert=concealed;
  if(typeof forwardedRef==='function')forwardedRef(node);
  else if(forwardedRef)forwardedRef.current=node;
 }} aria-hidden={concealed?true:ariaHidden} hidden={concealed||hidden} style={{...style,display:concealed?'none':style?.display??'contents'}}>{children}</div>;
});
