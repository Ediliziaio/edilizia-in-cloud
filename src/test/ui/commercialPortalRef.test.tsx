import {createRef} from 'react';
import {afterEach,expect,it,vi} from 'vitest';
import {cleanup,render} from '@testing-library/react';
import {CommercialPortalConcealment} from '@/lib/commercial/visibility';
import {CommercialAccessVisibility} from '@/lib/commercial/visibilityContext';
afterEach(cleanup);
it('forwards a portal ref and preserves concealment even when child props request visibility',()=>{
 const ref=createRef<HTMLDivElement>();
 const content=(concealed:boolean)=><CommercialAccessVisibility.Provider value={concealed}><CommercialPortalConcealment ref={ref} className="portal-shell" hidden={false} aria-hidden={false} style={{display:'block',color:'red'}}>Private dialog</CommercialPortalConcealment></CommercialAccessVisibility.Provider>;
 const view=render(content(false));const node=ref.current!;
 expect(node).toHaveClass('portal-shell');expect(node).toBeVisible();expect(node.style.color).toBe('red');
 view.rerender(content(true));expect(ref.current).toBe(node);expect(node).not.toBeVisible();expect(node.inert).toBe(true);expect(node).toHaveAttribute('aria-hidden','true');
 view.rerender(content(false));expect(node).toBeVisible();expect(node.inert).toBe(false);expect(node).toHaveAttribute('aria-hidden','false');
});
it('attaches and releases callback refs used by portal libraries',()=>{
 const ref=vi.fn();const view=render(<CommercialPortalConcealment ref={ref}>Dialog</CommercialPortalConcealment>);
 expect(ref).toHaveBeenLastCalledWith(view.container.firstElementChild);view.unmount();expect(ref).toHaveBeenLastCalledWith(null);
});
