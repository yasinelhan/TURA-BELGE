A=http://127.0.0.1:8787
echo "== yanlış parola:"; curl -s -X POST $A/yonetim/giris -d '{"parola":"x"}'; echo
T=$(curl -s -X POST $A/yonetim/giris -H "Content-Type: application/json" -d '{"parola":"yerel-deneme-parolasi"}' | python3 -c "import json,sys;print(json.load(sys.stdin)['jeton'])")
H=(-s -H "Authorization: Bearer $T" -H "Content-Type: application/json")
echo "== oturumsuz api:"; curl -s $A/yonetim/api/durum; echo
echo "== başka kökenden yönetim:"; curl -s -H "Origin: https://kotu.site" -H "Authorization: Bearer $T" $A/yonetim/api/durum; echo
# sağlayıcıları sahtelere yönlendir
curl "${H[@]}" -X PUT $A/yonetim/api/saglayicilar/groq -d '{"adres":"http://127.0.0.1:9101/v1"}'; 
curl "${H[@]}" -X PUT $A/yonetim/api/saglayicilar/gemini -d '{"adres":"http://127.0.0.1:9103/v1"}';
curl "${H[@]}" -X PUT $A/yonetim/api/saglayicilar/cerebras -d '{"adres":"http://127.0.0.1:9102/v1"}';
curl "${H[@]}" -X PUT $A/yonetim/api/saglayicilar/openai -d '{"adres":"http://127.0.0.1:9102/v1"}'; echo
curl "${H[@]}" -X POST $A/yonetim/api/saglayicilar/groq/anahtar -d '{"deger":"groq-anahtar-1","etiket":"G1"}'
curl "${H[@]}" -X POST $A/yonetim/api/saglayicilar/gemini/anahtar -d '{"deger":"gemini-anahtar-1"}'
curl "${H[@]}" -X POST $A/yonetim/api/saglayicilar/cerebras/anahtar -d '{"deger":"kotu-anahtar-999","etiket":"Eski"}'
curl "${H[@]}" -X POST $A/yonetim/api/saglayicilar/cerebras/anahtar -d '{"deger":"iyi-anahtar-123","etiket":"Yeni"}'
curl "${H[@]}" -X POST $A/yonetim/api/saglayicilar/openai/anahtar -d '{"deger":"iyi-anahtar-123"}'; echo
echo "== cerebras dene:"; curl "${H[@]}" -X POST $A/yonetim/api/saglayicilar/cerebras/dene -d '{}'; echo
echo "== kasada düz anahtar var mı (SQLite dosyaları):"; grep -rl "iyi-anahtar-123" /home/claude/tura-anahtar-bulut/.wrangler/state 2>/dev/null | head -2; echo "(boşsa yok)"
echo "== genel yolu dene:"; curl "${H[@]}" -X POST $A/yonetim/api/yollar/genel/dene -d '{}' | python3 -c "import json,sys; d=json.load(sys.stdin); print('CEVAP:',d['saglayici'],d['model'],'|',d['cevap']); [print('  ',x['saglayici'],x['model'],x.get('anahtar'),'→',x['sonuc']) for x in d['denemeler']]"
# uygulamalar
R=$(curl "${H[@]}" -X POST $A/yonetim/api/uygulamalar -d '{"ad":"TURA Belge","tur":"gomulu","cihazGunluk":6,"toplamGunluk":100,"kokenler":["capacitor://localhost","https://yasinelhan.github.io"]}')
UA=$(echo "$R" | python3 -c "import json,sys;print(json.load(sys.stdin)['anahtar'])"); UID_=$(echo "$R" | python3 -c "import json,sys;print(json.load(sys.stdin)['uygulama']['id'])")
US=$(curl "${H[@]}" -X POST $A/yonetim/api/uygulamalar -d '{"ad":"Nahle sunucu","tur":"sunucu","toplamGunluk":0}' | python3 -c "import json,sys;print(json.load(sys.stdin)['anahtar'])")
echo "UA=$UA US=$US"
echo "== gömülü anahtar doğrudan:"; curl -s $A/v1/chat/completions -H "Authorization: Bearer $UA" -d '{}'; echo
echo "== cihaz kaydı (kısa kimlik):"; curl -s -X POST $A/v1/tura/cihaz -H "Authorization: Bearer $UA" -d '{"cihaz":"kisa"}'; echo
CJ=$(curl -s -X POST $A/v1/tura/cihaz -H "Authorization: Bearer $UA" -H "Content-Type: application/json" -d '{"cihaz":"cihaz-abcdef-1234567890"}' | python3 -c "import json,sys;d=json.load(sys.stdin);print(d['jeton'])"); echo "cihaz jetonu: ${CJ:0:40}…"
ist() { curl -s -D /tmp/h.txt $A/v1/chat/completions -H "Authorization: Bearer $1" -H "Content-Type: application/json" ${3:+-H "Origin: $3"} -d "$2" | head -c 160; echo; grep -i -E "x-tura-(yol|saglayici|model|kalan)" /tmp/h.txt | tr -d '\r' | tr '\n' ' '; echo; }
echo "== kısa soru (otomatik → hizli):"; ist "$CJ" '{"messages":[{"role":"user","content":"Merhaba, nasılsın?"}]}'
echo "== zor iş (→ akilli):"; ist "$CJ" '{"model":"gpt-4o-mini","messages":[{"role":"user","content":"Bu teoremi adım adım kanıtla."}]}'
echo "== görsel (→ gorsel), izinli kökenden:"; ist "$CJ" '{"messages":[{"role":"user","content":[{"type":"text","text":"oku"},{"type":"image_url","image_url":{"url":"data:image/png;base64,AAAA"}}]}]}' "capacitor://localhost"
UZUN=$(python3 -c "import json;print(json.dumps({'messages':[{'role':'user','content':'a'*2000+' özetle'}]}))")
echo "== orta uzunluk (→ genel):"; ist "$CJ" "$UZUN"
echo "== izinsiz kökenden:"; ist "$CJ" '{"messages":[]}' "https://kotu.site"
echo "== kota (6/gün) — son iki hak ve hak dolunca:"; for i in 1 2 3; do ist "$CJ" '{"messages":[{"role":"user","content":"x"}]}'; done
echo "== sunucu anahtarı, doğrudan model, akış:"; curl -sN $A/v1/chat/completions -H "Authorization: Bearer $US" -d '{"model":"cerebras:sahte-kucuk","stream":true,"messages":[]}' | while IFS= read -r l; do [ -n "$l" ] && echo "$(date +%S.%N | cut -c1-5) $l"; done
echo "== ses:"; head -c 3000 /dev/urandom > /tmp/s.webm; curl -s $A/v1/audio/transcriptions -H "Authorization: Bearer $US" -F model=whisper-1 -F language=tr -F "file=@/tmp/s.webm;type=audio/webm"; echo
echo "== gömme:"; curl -s $A/v1/embeddings -H "Authorization: Bearer $US" -d '{"model":"cerebras:sahte-embed","input":"x"}'; echo
echo "== cihaz iptal:"; curl "${H[@]}" -X POST $A/yonetim/api/cihaz/cihaz-abcdef-1234567890 -d '{"iptal":true}' >/dev/null; ist "$CJ" '{"messages":[]}'
echo "== anahtar yenile → eski cihaz jetonu:"; curl "${H[@]}" -X POST $A/yonetim/api/cihaz/cihaz-abcdef-1234567890 -d '{"iptal":false}' >/dev/null; NUA=$(curl "${H[@]}" -X POST $A/yonetim/api/uygulamalar/$UID_/yenile -d '{}' | python3 -c "import json,sys;print(json.load(sys.stdin)['anahtar'])"); sleep 11; ist "$CJ" '{"messages":[]}'
echo "NUA=$NUA" > /tmp/nua.env; echo "UA_ESKI=$UA" >> /tmp/nua.env; echo "T=$T" >> /tmp/nua.env
echo "== durum özeti:"; curl "${H[@]}" $A/yonetim/api/durum | python3 -c "import json,sys;d=json.load(sys.stdin);print(d['bugun'],'cihaz:',d['aktifCihaz'])"
echo "== kullanım:"; curl "${H[@]}" $A/yonetim/api/kullanim | head -c 400; echo
