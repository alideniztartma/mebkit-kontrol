"""Real-browser simulator regression. pip install playwright; playwright install chromium.
CHROMIUM_PATH=/path/to/chromium python tests/browser_smoke.py
Does not drive physical hardware."""
import os, pathlib, subprocess, time, sys
from playwright.sync_api import sync_playwright
ROOT=pathlib.Path(__file__).resolve().parents[1]
PORT=8788

def until(page, expr, timeout=8000):
    page.wait_for_function(expr,timeout=timeout)

def main():
    server=subprocess.Popen([sys.executable,'-m','http.server',str(PORT),'--directory',str(ROOT)],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    time.sleep(.6)
    try:
        with sync_playwright() as p:
            browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH') or None,args=['--no-sandbox'])
            for w,h in [(320,640),(390,844),(430,932),(1280,800)]:
                page=browser.new_page(viewport={'width':w,'height':h},has_touch=w<900,is_mobile=w<900)
                errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
                page.route('**/*',lambda r:r.continue_() if f'localhost:{PORT}' in r.request.url else r.abort())
                page.goto(f'http://localhost:{PORT}/');until(page,'()=>!!MK.app')
                page.locator('#mapEmpty [data-act=sim]').click();until(page,'()=>MK.app._freshTele()')
                for tab in ['drive','pet','map','auto','more']:
                    page.locator('.tb[data-sheet="'+tab+'"]').click()
                    assert page.locator('#btnStop').is_visible(),(w,tab,'missing stop')
                    assert page.evaluate("""()=>{let b=document.getElementById('btnStop').getBoundingClientRect();return !!document.elementFromPoint(b.x+b.width/2,b.y+b.height/2).closest('#btnStop')}"""),(w,tab,'stop blocked')
                page.locator('.tb[data-sheet="drive"]').click()
                if w==390:
                    # Start manual forward, then lock stop even while the original key is held.
                    page.evaluate("()=>{MK.Settings.set('autoBrake',false);MK.Settings.set('simNoise',false);MK.app.sim.lastDist=100;MK.app.sim.frontBlocked=false}")
                    page.keyboard.down('w');until(page,'()=>MK.app.sim.curL>0||MK.app.sim.curR>0')
                    page.locator('#btnStop').click();until(page,'()=>MK.app.sim.curL===0&&MK.app.sim.curR===0')
                    page.wait_for_timeout(850);assert page.evaluate('()=>MK.app.sim.curL===0&&MK.app.sim.curR===0')
                    page.keyboard.up('w')
                    # A fresh input after stop still works.
                    page.keyboard.down('w');until(page,'()=>MK.app.sim.curL>0||MK.app.sim.curR>0')
                    page.keyboard.up('w');until(page,'()=>MK.app.sim.curL===0&&MK.app.sim.curR===0')
                    # Autonomous heartbeat must exceed the watchdog interval, then explicit stop.
                    page.evaluate('()=>MK.app.setMode(1)');until(page,'()=>MK.app.sim.mode===1')
                    page.wait_for_timeout(1100);assert page.evaluate('()=>MK.app.sim.mode===1')
                    page.locator('#btnStop').click();until(page,'()=>MK.app.sim.mode===0')
                    # Disconnect safely even if a command is in flight.
                    page.keyboard.down('w');until(page,'()=>MK.app.sim.curL>0||MK.app.sim.curR>0')
                    page.evaluate('()=>MK.app.disconnect(true)');until(page,'()=>!MK.app.connected')
                    page.keyboard.up('w')
                    page.wait_for_timeout(300);assert page.evaluate('()=>MK.app.sim.curL===0&&MK.app.sim.curR===0')
                    page.evaluate("()=>MK.app.connect('sim')");until(page,'()=>MK.app._freshTele()')
                    assert page.evaluate('()=>MK.app.sim.mode===0&&MK.app.sim.curL===0')
                    # Explicit map load, changed cell size, no silent map deletion.
                    assert page.evaluate("""()=>{let a=MK.app;a._applyMapData({grid:{cell:8,cells:[[1,1,4]]},pose:{x:0,y:0,th:1.57}});return a.grid.cell===8&&a.grid.get(1,1)===4}""")
                    # Sonar disable must be reflected in the simulated firmware too.
                    page.evaluate("()=>MK.Settings.set('noSonar',true)");until(page,'()=>MK.app.sim.cfgFlags&64')
                    page.evaluate('()=>MK.app.setMode(2)');assert page.evaluate('()=>MK.app.mode===0')
                    page.evaluate("()=>MK.Settings.set('noSonar',false)");until(page,'()=>!(MK.app.sim.cfgFlags&64)')
                    # Local negated command must not move.
                    page.locator('.tb[data-sheet="pet"]').click();page.locator('#voiceText').fill('ileri gitme')
                    page.locator('#voiceSend').click();assert page.evaluate('()=>MK.app.override===null')
                    # No telemetry while a motor command is active: app and sim stop.
                    page.locator('.tb[data-sheet="drive"]').click();page.keyboard.down('w')
                    until(page,'()=>MK.app.sim.curL>0||MK.app.sim.curR>0')
                    page.evaluate('()=>{MK.app.sim.teleMs=0;MK.app.tele.recv=performance.now()-2000}')
                    until(page,'()=>MK.app.sim.curL===0&&MK.app.sim.curR===0')
                    page.keyboard.up('w')
                assert not errors,(w,errors)
                print(f'{w}x{h}: OK',flush=True);page.close()
            browser.close()
    finally:server.terminate()
if __name__=='__main__':main()
