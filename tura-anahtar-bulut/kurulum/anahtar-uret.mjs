// KASA_ANAHTARI üretir (bir kez). Bu değeri kaybetmeyin ve değiştirmeyin:
// değişirse kayıtlı sağlayıcı anahtarları çözülemez ve bütün cihaz jetonları geçersiz olur.
import { randomBytes } from "node:crypto";
console.log(randomBytes(36).toString("base64url"));
