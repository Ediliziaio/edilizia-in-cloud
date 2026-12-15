import {expect,test} from "@playwright/test";

for (const width of [390,1440]) {
  test("Registrazione senza carta a "+width+"px",async({page})=>{
    await page.setViewportSize({width,height:844});
    let sent=0;
    await page.route("**/*",route=>{
      const url=new URL(route.request().url());
      if(url.origin==="http://127.0.0.1:48973")return route.continue();
      if(url.pathname==="/auth/v1/signup"){
        if(route.request().method()==="POST") sent++;
        return route.fulfill({status:200,headers:{"access-control-allow-origin":"*","access-control-allow-headers":"*","access-control-allow-methods":"POST, OPTIONS"},json:{id:"local-fixture",aud:"authenticated",email:"test@example.invalid",identities:[]}});
      }
      return route.abort();
    });
    await page.goto("/registrati",{waitUntil:"domcontentloaded"});
    await page.getByLabel("Email di lavoro").fill("test@example.invalid",{timeout:12000});
    await page.getByLabel("Password",{exact:true}).fill("Trial-Free-Test-483!");
    await expect(page.getByRole("button",{name:"Conferma email"})).toBeVisible();
    expect(await page.locator("body").evaluate(el=>el.scrollWidth<=window.innerWidth)).toBe(true);
    await page.getByRole("button",{name:"Conferma email"}).click();
    await expect(page.getByText("Controlla la tua email")).toBeVisible();
    expect(sent).toBe(1);
  });
}
