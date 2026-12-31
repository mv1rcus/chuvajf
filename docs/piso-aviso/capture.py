import json,sys,time,os,subprocess as sp,base64,threading,urllib.request as u
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
import websocket
os.chdir(Path(__file__).resolve().parent)
class Server(SimpleHTTPRequestHandler):
 def log_message(self,*a):pass
 def do_POST(self):
  names={'/capture':'capture.webm','/capture-fixed':'capture.ivf','/mix-fixed':'mix.wav'}
  if self.path.startswith('/capture-fixed-') and self.path[15:].isdigit():names[self.path]='capture-'+self.path[15:]+'.ivf'
  if self.path not in names:self.send_error(404);return
  Path(names[self.path]).write_bytes(self.rfile.read(int(self.headers['Content-Length'])));self.send_response(200);self.end_headers()
sv=ThreadingHTTPServer(('127.0.0.1',0),Server);threading.Thread(target=sv.serve_forever,daemon=True).start()
logpath='chrome'+('-'+sys.argv[2] if len(sys.argv)>2 and sys.argv[1]=='--part' else '')+'.log';log=open(logpath,'w');p=sp.Popen(['google-chrome','--headless=new','--no-sandbox','--disable-gpu','--disable-dev-shm-usage','--disable-background-timer-throttling','--disable-renderer-backgrounding','--autoplay-policy=no-user-gesture-required','--remote-debugging-address=127.0.0.1','--remote-debugging-port=0','--remote-allow-origins=*','--window-size=790,1410',f'http://127.0.0.1:{sv.server_port}/'],stdout=log,stderr=log)
try:
 deadline=time.time()+10
 while time.time()<deadline:
  rows=Path(logpath).read_text().splitlines();match=[l for l in rows if 'DevTools listening on' in l]
  if match:break
  time.sleep(.08)
 else:raise TimeoutError('chrome startup')
 port=match[-1].split(':')[2].split('/')[0]; tabs=json.load(u.urlopen(f'http://127.0.0.1:{port}/json/list'))
 ws=websocket.create_connection(next(t['webSocketDebuggerUrl'] for t in tabs if t['type']=='page'),timeout=180,suppress_origin=True);i=0
 def call(method,**kw):
  global i
  i+=1;ws.send(json.dumps(dict(id=i,method=method,params=kw)))
  while True:
   o=json.loads(ws.recv());
   if o.get('id')==i:
    if 'error'in o:raise RuntimeError(o)
    return o['result']
 def eval(s):
  o=call('Runtime.evaluate',expression=s,awaitPromise=True,returnByValue=True);
  if 'exceptionDetails' in o:raise RuntimeError(o['exceptionDetails'])
  return o['result'].get('value')
 call('Emulation.setDeviceMetricsOverride',width=1080,height=1920,deviceScaleFactor=1,mobile=False)
 for _ in range(50):
  if eval("typeof window.render === 'function'"):break
  time.sleep(.1)
 if sys.argv[1:]==['--mix']:
  print(eval('window.mixFixed()'),flush=True)
 elif len(sys.argv)>2 and sys.argv[1]=='--part':
  a,b=map(int,sys.argv[2:]);print(eval(f'window.recordFixed({a},{b})'),flush=True)
 elif sys.argv[1:]==['--fixed']:
  print(eval('window.mixFixed()'),flush=True);print(eval('window.recordFixed()'),flush=True)
 elif len(sys.argv)>1:
  for x in sys.argv[1:]:
   eval(f'window.render({float(x)})');d=call('Page.captureScreenshot',format='jpeg',quality=90,fromSurface=True);Path('/downloads/chuvajf-previa-'+x+'.jpg').write_bytes(base64.b64decode(d['data']))
 else:print(eval('window.record()'),flush=True)
finally:
 p.terminate();p.wait(timeout=5)
