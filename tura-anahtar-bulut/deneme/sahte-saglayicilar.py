# Sahte sağlayıcılar: 9101 hep 429, 9102 çalışan (anahtar 'iyi'), 9103 hep 500
import json, sys, time, threading, io
from email.parser import BytesParser
from email.policy import HTTP
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
class H(BaseHTTPRequestHandler):
    def log_message(self,*a): pass
    def yaz(self, kod, obj, basliklar={}):
        b=json.dumps(obj).encode(); self.send_response(kod)
        self.send_header('Content-Type','application/json'); self.send_header('Content-Length',str(len(b)))
        for k,v in basliklar.items(): self.send_header(k,v)
        self.end_headers(); self.wfile.write(b)
    def anahtar(self): return self.headers.get('Authorization','').replace('Bearer ','')
    def do_GET(self):
        p=self.server.server_port
        if p==9102 and self.path.startswith('/api/v1/models'):
            import os
            n=int(open('/tmp/katalog-sayac').read()) if os.path.exists('/tmp/katalog-sayac') else 0
            open('/tmp/katalog-sayac','w').write(str(n+1))
            l=[{"id":"google/gemini-x","name":"Google: Gemini X","created":1700000000,"context_length":1000000,"pricing":{"prompt":"0.0000003","completion":"0.0000025"},"architecture":{"input_modalities":["text","image"]}},
               {"id":"meta-llama/llama-x:free","name":"Meta: Llama X (free)","created":1700000001,"context_length":131072,"pricing":{"prompt":"0","completion":"0"},"architecture":{"input_modalities":["text"]}}]
            if n>=1: l.append({"id":"yenisirket/super-model","name":"YeniŞirket: Süper Model","created":1800000000,"context_length":256000,"pricing":{"prompt":"0","completion":"0"},"architecture":{"input_modalities":["text"]}})
            return self.yaz(200,{"data":l})
        if p==9102 and self.path.endswith('/models'):
            if self.anahtar()!='iyi-anahtar-123': return self.yaz(401,{"error":{"message":"bad key"}})
            return self.yaz(200,{"data":[{"id":"sahte-buyuk"},{"id":"sahte-kucuk"},{"id":"sahte-embed"}]})
        self.yaz(404,{})
    def do_POST(self):
        p=self.server.server_port; n=int(self.headers.get('Content-Length',0)); ham=self.rfile.read(n)
        if p==9101: return self.yaz(429,{"error":{"message":"Rate limit reached"}},{"Retry-After":"30"})
        if p==9103: return self.yaz(500,{"error":{"message":"internal"}})
        if self.anahtar()!='iyi-anahtar-123': return self.yaz(401,{"error":{"message":"Invalid API Key"}})
        if self.path.endswith('/audio/transcriptions'):
            ct=self.headers['Content-Type']
            m=BytesParser(policy=HTTP).parsebytes(b'Content-Type: '+ct.encode()+b'\r\n\r\n'+ham)
            alan={}
            for p in m.iter_parts():
                alan[p.get_param('name',header='content-disposition')]=(p.get_filename(),p.get_payload(decode=True))
            return self.yaz(200,{"text":f"model={alan['model'][1].decode()} dil={alan.get('language',(0,b'-'))[1].decode()} bayt={len(alan['file'][1])} ad={alan['file'][0]}"})
        g=json.loads(ham)
        if self.path.endswith('/embeddings'):
            return self.yaz(200,{"data":[{"embedding":[0.1,0.2,0.3]}],"model":g['model']})
        if g.get('model')=='yok-model': return self.yaz(404,{"error":{"message":"model not found"}})
        if g.get('stream'):
            self.send_response(200); self.send_header('Content-Type','text/event-stream'); self.end_headers()
            for t in ['Mer','ha','ba ','dün','ya']:
                self.wfile.write(f'data: {json.dumps({"choices":[{"delta":{"content":t}}]})}\n\n'.encode()); self.wfile.flush(); time.sleep(0.15)
            self.wfile.write(b'data: [DONE]\n\n'); return
        son=[m for m in g.get('messages',[]) if m.get('role')=='user']
        son=son[-1]['content'] if son else ''
        son=son if isinstance(son,str) else str(son)
        if g.get('messages') and g['messages'][0].get('role')=='system' and 'istem mühendisi' in str(g['messages'][0].get('content')):
            return self.yaz(200,{"choices":[{"message":{"role":"assistant","content":"Deneyimli bir matematikçi olarak, aşağıdaki teoremi adım adım kanıtla. Varsayımlarını belirt ve sonucu kontrol et. Çıktı: numaralı adımlar."}}]})
        self.yaz(200,{"choices":[{"message":{"role":"assistant","content":f"Merhaba, ben {g['model']} (sıcaklık={g.get('temperature')}) | son mesaj: {son[:90]}"}}]})
for port in (9101,9102,9103):
    s=ThreadingHTTPServer(('127.0.0.1',port),H); threading.Thread(target=s.serve_forever,daemon=True).start()
print("hazir",flush=True); threading.Event().wait()
