import {useContext,type ReactNode} from 'react';
import {CommercialAccessVisibility} from './visibilityContext';
export function CommercialPortalConcealment({children}:{children:ReactNode}){
 const concealed=useContext(CommercialAccessVisibility);
 return <div data-commercial-portal="" ref={node=>{if(node)node.inert=concealed;}} aria-hidden={concealed?true:undefined} hidden={concealed} style={{display:concealed?'none':'contents'}}>{children}</div>;
}
