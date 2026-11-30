// ==========================================
// PLN Drive - DriverProfilServer.gs (role Driver: halaman Profil & Pengaturan)
// Bergantung pada Kode.gs: bukaTabel_, cariBaris_, tulis_, teks_, hashPassword_, cekPassword_, aktif_
// Bergantung pada Driver.gs: DRV, driverSesi_, driverBisaDitugaskan_
// Fungsi publik: driverProfil(sid), driverUbahNoHp(sid, noHp), driverUbahPassword(sid, lama, baru),
//   driverUbahNama(sid, nama, password), driverMintaKodeEmail(sid, emailBaru, password), driverVerifikasiEmail(sid, kode),
//   driverUbahSim(sid, tanggal)
// Identitas selalu dari sesi di server (sid). Driver hanya mengubah data miliknya sendiri.
// Dapat diubah driver: No. HP, nama (butuh password), email (butuh password + kode ke email baru), masa berlaku SIM, password.
// Username, jenis driver, dan status tetap dikelola admin. Perubahan nama, email, dan SIM dicatat di sheet LOG_PROFIL.
// Nama file sengaja tidak sama dengan file HTML (Apps Script tidak mengizinkan nama dasar yang sama).
// ==========================================

var PRF = {
  PASSWORD_MIN: 8,
  GAGAL_MAKS: 5,            // salah password lama berturut-turut sebelum dikunci sementara
  GAGAL_DETIK: 15 * 60,     // lama penguncian (CacheService)
  LOG: 'LOG_PROFIL',        // sheet catatan perubahan (dibuat otomatis bila belum ada)
  KODE_DETIK: 10 * 60,      // masa berlaku kode verifikasi email
  KODE_GAGAL_MAKS: 5,       // salah memasukkan kode sebelum kode dibatalkan
  KIRIM_JEDA: 60,           // jarak minimal antar pengiriman kode (detik)
  KIRIM_MAKS: 5,            // maksimal pengiriman kode per 6 jam per akun
  KIRIM_JENDELA: 6 * 3600,
  NAMA_MIN: 2, NAMA_MAKS: 60
};

function driverProfil(sid) {
  try {
    const sesi = driverSesi_(sid);
    if (sesi.galat) return sesi.galat;
    const t = bukaTabel_(), i = cariBaris_(t, 'ID_PENGGUNA', sesi.user.id);
    if (i === -1) return { ok: false, kode: 'DB', pesan: 'Akun tidak ditemukan.' };
    const r = t.data[i];

    const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
    const hari = Utilities.formatDate(new Date(), DRV.ZONA, 'yyyy-MM-dd');
    const drv = DRV.baca(ss, 'DRIVER').find(d => DRV.sama(d.ID_PENGGUNA, sesi.user.id));
    let driver = null;
    if (drv) {
      const sim = DRV.tglBebas(drv.MASA_BERLAKU_SIM);
      driver = {
        idDriver: String(drv.ID_DRIVER), jenis: String(drv.JENIS_DRIVER || '').trim(), status: String(DRV.statusDrv(drv) || '').trim(),
        simBerlaku: sim, simSisaHari: sim ? DRV.selisihHari(hari, sim) : null
      };
    }
    return {
      ok: true, hari: hari,
      profil: { id: teks_(r[t.h.ID_PENGGUNA]), nama: teks_(r[t.h.NAMA]), username: teks_(r[t.h.USERNAME]), email: teks_(r[t.h.EMAIL]), noHp: noHpRapi_(r[t.h.NO_HP]) },
      driver: driver, penugasan: driverBisaDitugaskan_(drv, hari)
    };
  } catch (e) {
    return { ok: false, kode: 'DB', pesan: 'Gagal membaca database: ' + e.message };
  }
}

function driverUbahNoHp(sid, noHp) {
  const lock = LockService.getScriptLock();
  try {
    const sesi = driverSesi_(sid);
    if (sesi.galat) return sesi.galat;
    const baru = String(noHp == null ? '' : noHp).trim().replace(/[\s-]/g, '').replace(/^\+?62/, '0');   // sama dengan aturan di pendaftaran
    if (!/^0\d{8,13}$/.test(baru)) return { ok: false, pesan: 'No. HP tidak valid. Contoh: 081234567890' };

    lock.waitLock(15000);
    const t = bukaTabel_(), i = cariBaris_(t, 'ID_PENGGUNA', sesi.user.id);
    if (i === -1) return { ok: false, pesan: 'Akun tidak ditemukan.' };
    t.sheet.getRange(i + 2, t.h.NO_HP + 1).setNumberFormat('@').setValue(baru);   // teks, supaya angka 0 di depan tidak hilang
    return { ok: true, noHp: baru };
  } catch (e) {
    return { ok: false, pesan: 'Gagal menyimpan: ' + e.message };
  } finally {
    try { lock.releaseLock(); } catch (x) {}
  }
}

function driverUbahPassword(sid, lama, baru) {
  const lock = LockService.getScriptLock();
  try {
    const sesi = driverSesi_(sid);
    if (sesi.galat) return sesi.galat;
    lama = String(lama == null ? '' : lama); baru = String(baru == null ? '' : baru);
    if (!lama) return { ok: false, pesan: 'Password saat ini wajib diisi.' };
    if (baru.length < PRF.PASSWORD_MIN) return { ok: false, pesan: 'Password baru minimal ' + PRF.PASSWORD_MIN + ' karakter.' };
    if (baru === lama) return { ok: false, pesan: 'Password baru harus berbeda dari password saat ini.' };

    // Batasi tebakan password lama (melindungi bila sesi dipakai orang lain)
    const cache = CacheService.getScriptCache(), kunci = 'pwgagal_' + sesi.user.id;
    const gagal = Number(cache.get(kunci)) || 0;
    if (gagal >= PRF.GAGAL_MAKS) return { ok: false, pesan: 'Terlalu banyak percobaan. Coba lagi dalam 15 menit.' };

    lock.waitLock(15000);
    const t = bukaTabel_(), i = cariBaris_(t, 'ID_PENGGUNA', sesi.user.id);
    if (i === -1) return { ok: false, pesan: 'Akun tidak ditemukan.' };
    if (!cekPassword_(lama, t.data[i][t.h.PASSWORD])) {
      cache.put(kunci, String(gagal + 1), PRF.GAGAL_DETIK);
      return { ok: false, pesan: 'Password saat ini salah.' };
    }
    tulis_(t, i, 'PASSWORD', hashPassword_(baru));
    cache.remove(kunci);
    return { ok: true };
  } catch (e) {
    return { ok: false, pesan: 'Gagal menyimpan: ' + e.message };
  } finally {
    try { lock.releaseLock(); } catch (x) {}
  }
}

// Nomor HP yang tersimpan sebagai angka kehilangan 0 di depan (812... menjadi 0812...)
function noHpRapi_(v) {
  const s = String(v == null ? '' : v).replace(/\D/g, '');
  return s && s[0] === '8' ? '0' + s : s;
}


// =====================================================================
// Ubah nama, email, dan masa berlaku SIM
// =====================================================================

// Cek password saat ini dengan batas percobaan yang sama dengan ganti password. Hasil: '' bila benar, selain itu pesan galat.
function prfCekPassword_(idUser, password, hash) {
  const cache = CacheService.getScriptCache(), kunci = 'pwgagal_' + idUser;
  const gagal = Number(cache.get(kunci)) || 0;
  if (gagal >= PRF.GAGAL_MAKS) return 'Terlalu banyak percobaan. Coba lagi dalam 15 menit.';
  if (!password) return 'Password saat ini wajib diisi.';
  if (!cekPassword_(password, hash)) { cache.put(kunci, String(gagal + 1), PRF.GAGAL_DETIK); return 'Password saat ini salah.'; }
  cache.remove(kunci);
  return '';
}

// Catatan perubahan. Kegagalan mencatat tidak boleh membatalkan perubahan itu sendiri.
function prfLog_(idUser, kolom, lama, baru) {
  try {
    const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
    let sh = ss.getSheetByName(PRF.LOG);
    if (!sh) { sh = ss.insertSheet(PRF.LOG); sh.appendRow(['WAKTU', 'ID_PENGGUNA', 'KOLOM', 'NILAI_LAMA', 'NILAI_BARU']); sh.setFrozenRows(1); }
    sh.appendRow([Utilities.formatDate(new Date(), DRV.ZONA, 'yyyy-MM-dd HH:mm:ss'), idUser, kolom, "'" + String(lama), "'" + String(baru)]);
  } catch (e) {}
}

function driverUbahNama(sid, nama, password) {
  const lock = LockService.getScriptLock();
  try {
    const sesi = driverSesi_(sid);
    if (sesi.galat) return sesi.galat;
    nama = String(nama == null ? '' : nama).trim().replace(/\s+/g, ' ');
    if (nama.length < PRF.NAMA_MIN || nama.length > PRF.NAMA_MAKS) return { ok: false, pesan: 'Nama ' + PRF.NAMA_MIN + '-' + PRF.NAMA_MAKS + ' karakter.' };
    if (!/^[\p{L}][\p{L} .,'-]*$/u.test(nama)) return { ok: false, pesan: 'Nama hanya boleh berisi huruf, spasi, titik, koma, apostrof, atau tanda hubung.' };

    lock.waitLock(15000);
    const t = bukaTabel_(), i = cariBaris_(t, 'ID_PENGGUNA', sesi.user.id);
    if (i === -1) return { ok: false, pesan: 'Akun tidak ditemukan.' };
    const lama = teks_(t.data[i][t.h.NAMA]);
    if (lama === nama) return { ok: false, pesan: 'Nama tidak berubah.' };
    const salah = prfCekPassword_(sesi.user.id, password, t.data[i][t.h.PASSWORD]);
    if (salah) return { ok: false, pesan: salah, kolom: 'password' };
    tulis_(t, i, 'NAMA', nama);
    prfLog_(sesi.user.id, 'NAMA', lama, nama);
    return { ok: true, nama: nama };
  } catch (e) {
    return { ok: false, pesan: 'Gagal menyimpan: ' + e.message };
  } finally {
    try { lock.releaseLock(); } catch (x) {}
  }
}

// ---------- Email: kode 6 angka dikirim ke email baru, email baru berlaku setelah kode benar ----------
function prfHashKode_(idUser, email, kode) {
  const b = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, idUser + '|' + email + '|' + kode);
  return Utilities.base64Encode(b);
}

function prfSamarkan_(email) {
  const p = String(email).split('@');
  return (p[0].charAt(0) || '') + '***@' + (p[1] || '');
}

function prfKirimKode_(ke, nama, kode) {
  const menit = Math.round(PRF.KODE_DETIK / 60);
  const html =
    '<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;border:1px solid #E5E7EB;border-radius:12px;overflow:hidden">' +
    '<div style="background:#F7E52A;padding:18px 24px;font-weight:700;font-size:18px;color:#111827">' + escapeHtml_(APP_NAME) + '</div>' +
    '<div style="padding:24px;color:#111827;font-size:14px;line-height:1.6"><p>Halo ' + escapeHtml_(nama) + ',</p>' +
    '<p>Gunakan kode berikut untuk memverifikasi email baru akun Anda:</p>' +
    '<p style="margin:22px 0;text-align:center"><span style="display:inline-block;background:#F3F5F9;border-radius:10px;padding:14px 26px;font-size:30px;font-weight:700;letter-spacing:8px">' + kode + '</span></p>' +
    '<p style="font-size:12px;color:#6B7280">Kode berlaku ' + menit + ' menit. Jika Anda tidak merasa meminta ini, abaikan email ini dan jangan berikan kode kepada siapa pun.</p></div>' +
    '<div style="background:#F7F9FD;padding:12px 24px;font-size:11px;color:#6B7280">PT PLN (Persero) UP3 Malang</div></div>';
  MailApp.sendEmail({
    to: ke, subject: 'Kode verifikasi email ' + APP_NAME, name: APP_NAME, htmlBody: html,
    body: 'Halo ' + nama + ',\n\nKode verifikasi email baru Anda: ' + kode + '\nBerlaku ' + menit + ' menit. Jika Anda tidak merasa meminta ini, abaikan email ini.'
  });
}

function driverMintaKodeEmail(sid, emailBaru, password) {
  const lock = LockService.getScriptLock();
  try {
    const sesi = driverSesi_(sid);
    if (sesi.galat) return sesi.galat;
    const email = String(emailBaru == null ? '' : emailBaru).trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 100) return { ok: false, pesan: 'Format email tidak valid.', kolom: 'email' };

    lock.waitLock(15000);
    const t = bukaTabel_(), i = cariBaris_(t, 'ID_PENGGUNA', sesi.user.id);
    if (i === -1) return { ok: false, pesan: 'Akun tidak ditemukan.' };
    if (teks_(t.data[i][t.h.EMAIL]).toLowerCase() === email) return { ok: false, pesan: 'Itu sudah menjadi email akun Anda.', kolom: 'email' };
    const salah = prfCekPassword_(sesi.user.id, password, t.data[i][t.h.PASSWORD]);
    if (salah) return { ok: false, pesan: salah, kolom: 'password' };
    if (cariBaris_(t, 'EMAIL', email) !== -1) return { ok: false, pesan: 'Email tersebut sudah dipakai akun lain.', kolom: 'email' };

    // Batasi pengiriman: jeda antar kiriman dan jumlah per 6 jam (mencegah email dikirim berulang ke alamat orang lain)
    const cache = CacheService.getScriptCache(), kJeda = 'emailjeda_' + sesi.user.id, kJml = 'emailkirim_' + sesi.user.id;
    const jeda = Number(cache.get(kJeda)) || 0;
    if (jeda) {
      const sisa = Math.max(1, PRF.KIRIM_JEDA - Math.round((Date.now() - jeda) / 1000));
      return { ok: false, pesan: 'Tunggu ' + sisa + ' detik sebelum meminta kode lagi.', tunggu: sisa };
    }
    const jml = Number(cache.get(kJml)) || 0;
    if (jml >= PRF.KIRIM_MAKS) return { ok: false, pesan: 'Terlalu banyak permintaan kode. Coba lagi beberapa jam lagi.' };

    const kode = String(100000 + Math.floor(Math.random() * 900000));
    try { prfKirimKode_(email, teks_(t.data[i][t.h.NAMA]) || 'Pengguna', kode); }
    catch (e) { return { ok: false, pesan: 'Email gagal dikirim. Periksa alamat email lalu coba lagi.', kolom: 'email' }; }

    cache.put('emailkode_' + sesi.user.id, JSON.stringify({ e: email, h: prfHashKode_(sesi.user.id, email, kode), g: 0, x: Date.now() + PRF.KODE_DETIK * 1000 }), PRF.KODE_DETIK);
    cache.put(kJeda, String(Date.now()), PRF.KIRIM_JEDA);
    cache.put(kJml, String(jml + 1), PRF.KIRIM_JENDELA);
    return { ok: true, email: email, menit: Math.round(PRF.KODE_DETIK / 60), jeda: PRF.KIRIM_JEDA };
  } catch (e) {
    return { ok: false, pesan: 'Gagal memproses: ' + e.message };
  } finally {
    try { lock.releaseLock(); } catch (x) {}
  }
}

function driverVerifikasiEmail(sid, kode) {
  const lock = LockService.getScriptLock();
  try {
    const sesi = driverSesi_(sid);
    if (sesi.galat) return sesi.galat;
    kode = String(kode == null ? '' : kode).replace(/\s/g, '');
    if (!/^\d{6}$/.test(kode)) return { ok: false, pesan: 'Kode terdiri dari 6 angka.' };

    lock.waitLock(15000);
    const cache = CacheService.getScriptCache(), kunci = 'emailkode_' + sesi.user.id;
    const mentah = cache.get(kunci);
    if (!mentah) return { ok: false, pesan: 'Kode sudah kedaluwarsa. Minta kode baru.', kedaluwarsa: true };
    const c = JSON.parse(mentah);
    if (prfHashKode_(sesi.user.id, c.e, kode) !== c.h) {
      c.g = (c.g || 0) + 1;
      if (c.g >= PRF.KODE_GAGAL_MAKS) { cache.remove(kunci); return { ok: false, pesan: 'Terlalu banyak kode salah. Minta kode baru.', kedaluwarsa: true }; }
      cache.put(kunci, JSON.stringify(c), Math.max(1, Math.round((c.x - Date.now()) / 1000)));
      return { ok: false, pesan: 'Kode salah. Sisa percobaan: ' + (PRF.KODE_GAGAL_MAKS - c.g) + '.' };
    }

    const t = bukaTabel_(), i = cariBaris_(t, 'ID_PENGGUNA', sesi.user.id);
    if (i === -1) return { ok: false, pesan: 'Akun tidak ditemukan.' };
    const lain = cariBaris_(t, 'EMAIL', c.e);
    if (lain !== -1 && lain !== i) { cache.remove(kunci); return { ok: false, pesan: 'Email tersebut sudah dipakai akun lain.', kedaluwarsa: true }; }
    const lama = teks_(t.data[i][t.h.EMAIL]), nama = teks_(t.data[i][t.h.NAMA]) || 'Pengguna';
    tulis_(t, i, 'EMAIL', c.e);
    cache.remove(kunci);
    prfLog_(sesi.user.id, 'EMAIL', lama, c.e);

    // Pemberitahuan ke email lama (bila ada), supaya pemilik akun tahu jika perubahan ini bukan dari dirinya
    if (lama) {
      try {
        MailApp.sendEmail({
          to: lama, subject: 'Email akun ' + APP_NAME + ' diganti', name: APP_NAME,
          body: 'Halo ' + nama + ',\n\nEmail akun Anda diganti menjadi ' + prfSamarkan_(c.e) + '. Mulai sekarang masuk memakai email baru tersebut.\nJika bukan Anda yang melakukan ini, segera hubungi admin.'
        });
      } catch (e) {}
    }
    return { ok: true, email: c.e };
  } catch (e) {
    return { ok: false, pesan: 'Gagal menyimpan: ' + e.message };
  } finally {
    try { lock.releaseLock(); } catch (x) {}
  }
}

// ---------- Masa berlaku SIM: driver mengubah langsung, perubahan dicatat di LOG_PROFIL ----------
function driverUbahSim(sid, tanggal) {
  const lock = LockService.getScriptLock();
  try {
    const sesi = driverSesi_(sid);
    if (sesi.galat) return sesi.galat;
    const s = String(tanggal == null ? '' : tanggal).trim();
    const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    const tg = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
    if (!tg || tg.getFullYear() !== Number(m[1]) || tg.getMonth() !== Number(m[2]) - 1 || tg.getDate() !== Number(m[3])) return { ok: false, pesan: 'Tanggal tidak valid.' };
    const hari = Utilities.formatDate(new Date(), DRV.ZONA, 'yyyy-MM-dd');
    const selisih = DRV.selisihHari(hari, s);
    if (selisih < -366 || selisih > 366 * 6) return { ok: false, pesan: 'Tanggal tidak masuk akal. Periksa kembali masa berlaku SIM Anda.' };

    lock.waitLock(15000);
    const dt = bukaSheet_('DRIVER', ['ID_DRIVER', 'ID_PENGGUNA', 'MASA_BERLAKU_SIM']), i = cariBaris_(dt, 'ID_PENGGUNA', sesi.user.id);
    if (i === -1) return { ok: false, pesan: 'Anda belum terdaftar sebagai driver. Hubungi admin.' };
    const lama = DRV.tglBebas(dt.data[i][dt.h.MASA_BERLAKU_SIM]);
    if (lama === s) return { ok: false, pesan: 'Tanggal tidak berubah.' };
    dt.sheet.getRange(i + 2, dt.h.MASA_BERLAKU_SIM + 1).setValue(tg).setNumberFormat('yyyy-mm-dd');
    prfLog_(sesi.user.id, 'MASA_BERLAKU_SIM', lama || '(kosong)', s);
    return { ok: true, simBerlaku: s, simSisaHari: selisih };
  } catch (e) {
    return { ok: false, pesan: 'Gagal menyimpan: ' + e.message };
  } finally {
    try { lock.releaseLock(); } catch (x) {}
  }
}