"""Optional Playwright smoke: CHROMIUM_PATH=/tmp/chromium python smoke.py."""
import os, subprocess, time
from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).parent
s=subprocess.Popen(['python','-m','http.server','8795','--directory',str(root)],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
try:
 time.sleep(.5)
 with sync_playwright() as p:
  exe=os.environ.get('CHROMIUM_PATH')
  b=p.chromium.launch(**({'executable_path':exe} if exe else {}),args=['--no-sandbox','--disable-dev-shm-usage'])
  for w,h in [(320,640),(390,844),(430,932),(1280,800)]:
   page=b.new_page(viewport={'width':w,'height':h},has_touch=w<900,is_mobile=w<900);errors=[]
   page.on('pageerror',lambda e:errors.append(str(e)))
   page.route('**/*',lambda r:r.continue_() if r.request.url.startswith('http://localhost:8795/') else r.abort())
   page.goto('http://localhost:8795/');page.locator('#connection').click();page.locator('#simulate').click()
   page.wait_for_function("document.querySelector('#connection').innerText.includes('Simülatör')")
   box=page.locator('#joy').bounding_box(); nav=page.locator('nav').bounding_box(); assert box['y']+box['height']<=nav['y']+1,(w,h,box,nav)
   page.mouse.move(box['x']+box['width']/2,box['y']+box['height']*.18);page.mouse.down()
   page.wait_for_timeout(300);assert page.locator('#motors').inner_text()!='0 / 0'
   page.mouse.up();page.wait_for_function("document.querySelector('#motors').innerText==='0 / 0'")
   for tab in ['pet','map','smart','more','drive']:
    page.locator('nav [data-page='+tab+']').click()
    assert page.locator('#stop').is_visible()
    assert page.evaluate("()=>document.documentElement.scrollWidth<=innerWidth")
    if tab=='pet':page.locator('#face').click();assert page.locator('#face').evaluate("(e)=>e.classList.contains('love')")
    if tab=='smart':
     page.locator('[data-mode=LINE]').click();page.wait_for_function("document.querySelector('#mode').innerText==='LINE'")
     page.locator('#stop').click();page.wait_for_function("document.querySelector('#mode').innerText==='IDLE'")
    if tab=='more':
     page.locator('#voiceText').fill('ileri');page.locator('#voiceSend').click();page.wait_for_function("document.querySelector('#motors').innerText!=='0 / 0'");page.wait_for_function("document.querySelector('#motors').innerText==='0 / 0'")
    if w==390:page.screenshot(path='/tmp/mebo3-'+tab+'.png')
   assert not errors,errors
   print(w,h,'passed',flush=True);page.close()
  page=b.new_page(viewport={'width':390,'height':844})
  page.add_init_script('''window.sent=[];window.MeboNative={connect(){window.dispatchEvent(new CustomEvent('mebo-link',{detail:{connected:true}}))},send(x){window.sent.push(x)},disconnect(){}};window.rx=x=>window.dispatchEvent(new CustomEvent('mebo-data',{detail:x}));''')
  page.goto('http://localhost:8795/');page.locator('#connection').click();page.locator('#ble').click()
  page.evaluate("rx('TEL 80 0 0 0 0 0 IDLE 1 0\\n')") 
  assert 'hazır' not in page.locator('#connection').inner_text()
  assert page.evaluate("sent.includes('?') && sent.every(x=>x==='?'||x==='STOP')")
  page.evaluate("window.dispatchEvent(new CustomEvent('mebo-diagnostic',{detail:'GATT 133 test'}))")
  assert 'GATT 133' in page.locator('#linkDetail').inner_text()
  page.evaluate("rx('MEBO 3\\nTEL 80 0 0 0 0 0 IDLE 1 0\\n')")
  assert 'hazır' not in page.locator('#connection').inner_text()
  page.evaluate("rx('ME');rx('BO 3.1\\nTEL 80 0 0 0 ');rx('0 0 IDLE 1 0\\n')")
  page.wait_for_function("document.querySelector('#connection').innerText.includes('hazır')")
  box=page.locator('#joy').bounding_box();page.mouse.move(box['x']+box['width']/2,box['y']+10);page.mouse.down()
  page.wait_for_function("sent.some(x=>x.startsWith('DRIVE'))")
  page.evaluate("window.dispatchEvent(new Event('blur'))");page.wait_for_timeout(200)
  assert page.evaluate("sent.at(-1)==='STOP'")
  page.mouse.up();page.close();print('fragmented native handshake and blur stop passed',flush=True)
finally:s.terminate()
