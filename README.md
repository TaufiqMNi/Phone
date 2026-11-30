# Waktu Azan

Web app (PWA) waktu solat untuk kegunaan sendiri, dibina untuk iPhone. Ia juga boleh digunakan di Android dan komputer.

## Ciri-ciri

- Waktu solat rasmi **JAKIM e-Solat** untuk semua 60 zon di Malaysia (melalui [api.waktusolat.app](https://api.waktusolat.app)).
- **Kesan lokasi automatik** (GPS), atau pilih negeri dan zon secara manual.
- Kiraan detik ke waktu seterusnya. Waktu sekarang dan waktu seterusnya ditonjolkan.
- Tarikh Masihi dan Hijrah. Pada hari Jumaat, "Zohor" dipaparkan sebagai "Jumaat".
- **Bunyi azan** pada setiap waktu solat fardhu, dengan butang loceng untuk hidupkan atau matikan azan bagi setiap waktu.
  - Nada loceng terbina dalam, atau **fail azan anda sendiri** (MP3/M4A). Boleh letak fail berasingan untuk azan Subuh.
- Peringatan 5, 10, 15 atau 30 minit sebelum masuk waktu.
- **Jadual bulanan**.
- **Widget skrin kunci** melalui app percuma Scriptable. Widget memaparkan waktu seterusnya, jam dan kiraan detik (lihat di bawah).
- **Tambah ke Kalendar iPhone** (fail `.ics`). Kalendar akan beri amaran pada setiap waktu solat walaupun telefon terkunci.
- Boleh digunakan **luar talian**: fail app dan data waktu untuk bulan ini serta bulan depan disimpan dalam telefon.
- Tema gelap atau cerah ikut tetapan telefon. Pilihan format 12 atau 24 jam.

## ⚠️ Had iPhone (penting)

iOS **tidak membenarkan** web app memainkan bunyi semasa app ditutup atau skrin terkunci. Jadi:

| Keadaan | Apa berlaku |
|---|---|
| App dibuka, skrin hidup | ✅ Azan berbunyi tepat pada waktu |
| App ditutup / skrin terkunci | ❌ Tiada bunyi dari app. Guna ciri **Tambah ke Kalendar** supaya iPhone beri amaran |

Tips:
- Setiap kali app dibuka, **ketik sekali di mana-mana** pada skrin (atau pada jalur "Ketik di sini untuk aktifkan bunyi azan"). iOS mewajibkan ketikan ini sebelum app boleh mainkan bunyi.
- Hidupkan **Tetapan → Kekalkan skrin sentiasa hidup** jika telefon diletak di atas stand, contohnya di rumah atau di pejabat.
- Untuk amaran Kalendar: **Settings → Sounds & Haptics → Calendar Alerts** untuk pilih nada amaran. Ulang "Tambah ke Kalendar" setiap bulan, atau pilih "Sehingga hujung tahun".

## 📱 Widget skrin kunci

iPhone hanya membenarkan widget daripada app yang dipasang dari App Store. Jadi widget ini menggunakan app percuma **[Scriptable](https://apps.apple.com/app/scriptable/id1405459188)**, yang menjalankan skrip `public/widget/waktu-azan-widget.js`.

1. Pasang Scriptable dari App Store.
2. Dalam web app Waktu Azan, tekan **📱 Widget skrin kunci**, kemudian **Salin kod widget**.
3. Buka Scriptable, tekan **+**, tampal kod, dan namakan skrip **Waktu Azan**.
4. Ketik skrip itu untuk jalankannya, kemudian pilih **Kesan lokasi saya** atau masukkan kod zon (cth. `SGR01`).
5. Tekan lama pada skrin kunci, kemudian pilih **Customize → Lock Screen**. Tambah widget **Scriptable**, ketik widget itu, dan pilih Script **Waktu Azan**.

| Saiz | Paparan |
|---|---|
| Segi empat (bawah jam) | 🌙 Asar 4:27 PM · kiraan detik `1:23:45` · waktu selepasnya |
| Sebaris (atas jam) | 🌙 Asar 4:27 PM |
| Bulat | Asar / 4:27 / PM |
| Skrin utama kecil / sederhana | Waktu seterusnya + kiraan detik (sederhana: senarai waktu hari ini) |

Nota:
- Kiraan detik dikemas kini sendiri oleh iOS. Selepas masuk waktu, iOS yang menentukan bila widget dimuat semula, jadi nama waktu baharu mungkin lewat beberapa minit untuk muncul. Sementara itu, kiraan akan mengira naik (masa sejak masuk waktu).
- Medan **Parameter** pada widget boleh diisi dengan kod zon (cth. `WLY01`) untuk menggunakan zon lain bagi widget tersebut.
- Widget ini tidak mengeluarkan bunyi. Untuk amaran semasa telefon terkunci, gunakan **Tambah ke Kalendar**.

## Cara pasang di iPhone

App perlu dihoskan di laman HTTPS. Cara paling mudah dan percuma ialah GitHub Pages.

### 1. Terbitkan ke GitHub Pages

1. GitHub Pages percuma hanya untuk repo **public**. Pergi ke **Settings → General → Danger Zone → Change visibility → Public**. App ini tiada data peribadi.
2. Pergi ke **Settings → Pages**, kemudian pada **Source** pilih **GitHub Actions**.
3. Gabungkan (merge) kod ini ke branch `main`. Workflow `.github/workflows/pages.yml` akan menerbitkan folder `public/` secara automatik.
4. Alamat app akan muncul di **Settings → Pages**, contohnya `https://<username>.github.io/Phone/`.

> Jika tak mahu jadikan repo public: buka [app.netlify.com/drop](https://app.netlify.com/drop), kemudian seret folder `public/` ke situ. Anda akan dapat alamat HTTPS dengan serta-merta.

### 2. Tambah ke Home Screen

1. Buka alamat app dalam **Safari**.
2. Tekan butang **Kongsi** (petak dengan anak panah ke atas), kemudian pilih **Add to Home Screen / Tambah ke Skrin Utama**.
3. Buka app dari ikon 🌙 di skrin utama. Pilih lokasi, dan app sedia digunakan.

## Struktur fail

```
public/
  index.html            Paparan utama
  styles.css            Gaya (tema gelap/cerah)
  app.js                Logik app: data, kiraan detik, azan, kalendar
  zones.js              Senarai 60 zon JAKIM
  sw.js                 Service worker (luar talian)
  manifest.webmanifest  Maklumat PWA
  icons/                Ikon app
  widget/waktu-azan-widget.js  Skrip widget skrin kunci untuk Scriptable
.github/workflows/pages.yml   Terbit automatik ke GitHub Pages
```

## Uji di komputer

```bash
cd public && python3 -m http.server 8000
```

Kemudian buka http://localhost:8000.

## Sumber data

Waktu solat daripada JAKIM (e-Solat), diambil melalui API komuniti [waktusolat.app](https://github.com/mptwaktusolat). JAKIM menerbitkan data mengikut tahun. Untuk tahun baharu, data hanya tersedia selepas JAKIM menerbitkannya.
