# 🎲 İkili Tavla (Tek Masalı — Maksimum 2 Kişilik)

Arkadaşınla oynaman için hazırlanmış, aynı anda **sadece 2 kişinin** bağlanabildiği gerçek zamanlı tavla sitesi.

## Özellikler
- **Sağa Doğru Toplama (Varsayılan):** Hem Beyaz hem Siyah oyuncu kendi ekranında pullarını sağ alt evine getirip **sağdaki toplama alanına** toplar. (Üst çubuktaki `Toplama: Sağa →` butonuyla isteyen kendi ekranını sola da çevirebilir.)
- **Kesin 2 Kişilik Masa Kilidi:** Masaya oturan ilk iki kişi Beyaz ve Siyah olur; 3. kişi linke girerse **"Masa Şu An Dolu (2/2)"** ekranıyla engellenir.
- **Bağlantı Kopma Koruması:** Yanlışlıkla sayfa yenilenirse veya internet anlık koparsa koltuk 45 saniye boyunca aynı tarayıcı için saklanır.
- **İsteğe Bağlı Oda Şifresi:** `ROOM_PIN` ortam değişkeni tanımlanırsa girişte şifre sorulur.
- **Tam Tavla Kuralları:** Kırık pul çıkarma zorunluluğu, kapı/kırma, çift zar (4 hamle), tam zar kullanma ve büyük zar kuralı, Mars (2 puan) tespiti, hamle geri alma ve hızlı hamle için çift tıklama.
- **Yerel Test Modu:** Node.js kurulu olmasa bile `public/index.html` dosyasına çift tıklayarak aynı ekranda 2 kişilik test edip oynayabilirsin.

---

## 1. Hiçbir Şey Kurmadan Hemen Test Et
`public/index.html` dosyasını tarayıcıda (Chrome/Edge/Opera) açman yeterli. Sunucu bulamadığında otomatik olarak **Yerel 2 Kişilik Mod** açılır; tahtayı ve sağa doğru toplama düzenini hemen deneyebilirsin.

---

## 2. Bilgisayarında Sunucu Olarak Çalıştırma (Node.js)
Bilgisayarında [Node.js LTS](https://nodejs.org/) kuruluysa bu klasörde terminal açıp:

```bash
npm install
npm start
```

Ardından tarayıcıda `http://localhost:3000` adresini aç. (İki farklı tarayıcı/gizli sekme açarak 2 kişilik online oyunu test edebilirsin; 3. sekme açarsan "Masa Dolu" uyarısını görürsün.)

İsteğe bağlı oda şifresi koymak için (PowerShell):
```powershell
$env:ROOM_PIN="1453"; npm start
```

---

## 3. Arkadaşınla İnternetten Oynamak İçin Ücretsiz Yayınlama (Render.com)
1. Bu `tavla` klasörünü GitHub'da bir repoya yükle.
2. [Render.com](https://render.com/) üzerinde ücretsiz hesap aç -> **New +** -> **Web Service**.
3. GitHub reponu seç:
   - **Runtime:** `Node`
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Instance Type:** `Free`
4. *(İsteğe bağlı)* **Environment Variables** kısmına `ROOM_PIN` ekleyip örn. `1234` yaz (böylece sadece şifreyi bilen arkadaşın masaya oturabilir).
5. **Create Web Service** de. Render sana `https://senin-tavlan.onrender.com` gibi bir link verecek. Linki arkadaşına atıp hemen oynamaya başlayabilirsiniz!
