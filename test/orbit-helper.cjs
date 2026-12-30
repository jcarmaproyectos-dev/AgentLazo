// Use the same controls as the user, including reduced-motion fixtures.
module.exports=async function reveal(page,label){
 const hub=page.locator("#orbit-hub");
 await hub.waitFor();
 if(await hub.getAttribute("aria-expanded")!=="true")await hub.click();
 const button=page.locator(".alz-orbit-buttons button[aria-label='"+label+"']");
 for(let n=0;n<11;n++){
  if(await button.isVisible())return button;
  await hub.press("ArrowRight");
  await page.waitForTimeout(await page.evaluate(()=>matchMedia("(prefers-reduced-motion: reduce)").matches)?15:360);
 }
 throw Error("No se pudo mostrar "+label);
}
