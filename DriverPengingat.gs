// ==========================================
// BookTrip PLN - DriverPengingat.gs (role Driver: pengingat email sebelum berangkat)
// Bergantung pada Kode.gs: SPREADSHEET_ID, APP_NAME, escapeHtml_
// Bergantung pada Driver.gs: DRV, driverBentukTugas_, driverMulaiMs_
//
// Fungsi yang berjalan otomatis (trigger tiap 5 menit): driverKirimPengingat()
//   Mengirim SATU email ke driver bila tugasnya berstatus Disetujui dan jam berangkatnya kurang dari 60 menit lagi.
//   Tidak mengubah data apa pun di sheet. Tanda "sudah dikirim" disimpan di Script Properties (kunci ingatemail_<ID_BOOKING>),
//   jadi satu tugas tidak pernah dikirimi email dua kali walau trigger berjalan berkali-kali.
//
// Dijalankan manual SEKALI dari editor Apps Script (pemilik skrip):
//   pasangPengingatDriver()  -> memasang trigger (aman dijalankan berulang: trigger tidak menggandakan)
//   ujiEmailPengingat()      -> mengirim contoh email ke akun Google pemilik skrip, untuk memastikan email sampai
//   hapusPengingatDriver()   -> mencabut trigger
// Pengingat di dalam portal (lonceng dan Beranda) terpisah dan tetap jalan tanpa trigger ini.
// ==========================================

var PGT = {
  MENIT: 60,            // email dikirim bila berangkat dalam sekian menit lagi
  JEDA_TRIGGER: 5,      // menit antar pengecekan (nilai yang diizinkan Apps Script: 1, 5, 10, 15, 30)
  TAHAN_HARI: 3,        // tanda "sudah dikirim" yang lebih tua dari ini dibersihkan
  AWALAN: 'ingatemail_',
  HANDLER: 'driverKirimPengingat'
};

function driverKirimPengingat() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return { terkirim: 0, dilewati: 'proses lain masih berjalan' };
  const hasil = { terkirim: 0, gagal: 0 };
  try {
    const ss = SpreadsheetApp.openById(SPREADSHEET_ID), props = PropertiesService.getScriptProperties();
    const sekarang = Date.now(), batas = PGT.MENIT * 60000;

    const mobil = {}, orang = {}, driver = {};
    DRV.baca(ss, 'MOBIL').forEach(m => mobil[String(m.ID_MOBIL).trim()] = m);
    DRV.baca(ss, 'PENGGUNA').forEach(u => orang[String(u.ID_PENGGUNA).trim()] = u);
    DRV.baca(ss, 'DRIVER').forEach(d => driver[String(d.ID_DRIVER).trim()] = d);

    DRV.baca(ss, 'BOOKING').forEach(b => {
      if (DRV.st(b.STATUS) !== 'disetujui' || DRV.kosong(b.ID_DRIVER)) return;
      const drv = driver[String(b.ID_DRIVER).trim()];
      if (!drv || /^(tidak|false|no|0|nonaktif)$/i.test(String(drv.STATUS_AKUN == null ? '' : drv.STATUS_AKUN).trim())) return;   // driver sudah tidak aktif

      const t = driverBentukTugas_(b, mobil, orang, []);
      const ms = driverMulaiMs_(t), sisa = ms - sekarang;
      if (!isFinite(ms) || sisa <= 0 || sisa > batas) return;          // hanya sebelum berangkat, dalam jendela pengingat

      const kunci = PGT.AWALAN + t.id;
      if (props.getProperty(kunci)) return;                            // sudah pernah dikirim

      const akun = orang[String(drv.ID_PENGGUNA).trim()] || {}, email = String(akun.EMAIL || '').trim();
      if (!email) { Logger.log('Pengingat dilewati: driver ' + drv.ID_DRIVER + ' tidak punya email.'); return; }
      try {
        pgtKirim_(email, String(akun.NAMA || 'Driver'), t, Math.max(1, Math.round(sisa / 60000)));
        props.setProperty(kunci, String(sekarang));                    // ditandai HANYA bila email berhasil terkirim (gagal -> dicoba lagi di putaran berikut)
        hasil.terkirim++;
      } catch (e) { hasil.gagal++; Logger.log('Pengingat gagal ke ' + email + ': ' + e.message); }
    });

    // Bersihkan tanda lama supaya Script Properties tidak menumpuk
    const lewat = sekarang - PGT.TAHAN_HARI * 86400000, semua = props.getProperties();
    Object.keys(semua).forEach(k => { if (k.indexOf(PGT.AWALAN) === 0 && Number(semua[k]) < lewat) props.deleteProperty(k); });
  } catch (e) {
    Logger.log('driverKirimPengingat error: ' + e.message);
    hasil.galat = e.message;
  } finally {
    try { lock.releaseLock(); } catch (x) {}
  }
  return hasil;
}

function pgtKirim_(ke, nama, t, menit) {
  const baris = (label, isi) => isi ? '<tr><td style="padding:4px 12px 4px 0;color:#6B7280;vertical-align:top;white-space:nowrap">' + label + '</td><td style="padding:4px 0;font-weight:600">' + escapeHtml_(isi) + '</td></tr>' : '';
  let url = '';
  try { url = ScriptApp.getService().getUrl() || ''; } catch (e) {}
  const html =
    '<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;border:1px solid #E5E7EB;border-radius:12px;overflow:hidden">' +
    '<div style="background:#F7E52A;padding:18px 24px;font-weight:700;font-size:18px;color:#111827">' + escapeHtml_(APP_NAME) + '</div>' +
    '<div style="padding:24px;color:#111827;font-size:14px;line-height:1.6">' +
    '<p>Halo ' + escapeHtml_(nama) + ',</p>' +
    '<p>Pengingat: Anda ditugaskan berangkat <b>pukul ' + escapeHtml_(t.jam) + ' WIB</b> (sekitar ' + menit + ' menit lagi).</p>' +
    '<table style="font-size:14px;border-collapse:collapse;margin:8px 0 14px">' +
      baris('Tujuan', t.tujuan) + baris('Keperluan', t.keperluan) +
      baris('Pemohon', t.pemohon + (t.bagian ? ' (' + t.bagian + ')' : '')) + baris('No. HP', t.hp) +
      baris('Kendaraan', [t.mobil, t.plat].filter(Boolean).join(' · ')) + baris('Penumpang', t.penumpang ? t.penumpang + ' orang' : '') +
    '</table>' +
    '<p>Siapkan kendaraan, lalu tekan <b>Mulai</b> di portal saat berangkat.</p>' +
    (url ? '<p style="margin:22px 0"><a href="' + url + '" style="background:#F7E52A;color:#111827;font-weight:700;text-decoration:none;padding:12px 22px;border-radius:8px;display:inline-block">Buka Portal Driver</a></p>' : '') +
    '<p style="font-size:12px;color:#6B7280">Email ini dikirim otomatis. Bila tugas sudah tidak berlaku, abaikan.</p></div>' +
    '<div style="background:#F7F9FD;padding:12px 24px;font-size:11px;color:#6B7280">PT PLN (Persero) UP3 Malang</div></div>';
  const teks = 'Halo ' + nama + ',\n\nPengingat: Anda ditugaskan berangkat pukul ' + t.jam + ' WIB (sekitar ' + menit + ' menit lagi).\n' +
    'Tujuan: ' + (t.tujuan || '-') + '\nPemohon: ' + (t.pemohon || '-') + (t.hp ? ' (' + t.hp + ')' : '') + '\nKendaraan: ' + ([t.mobil, t.plat].filter(Boolean).join(' · ') || '-') +
    '\n\nSiapkan kendaraan, lalu tekan Mulai di portal saat berangkat.' + (url ? '\n' + url : '');
  MailApp.sendEmail({ to: ke, subject: 'Pengingat: berangkat ' + t.jam + ' WIB' + (t.tujuan ? ' ke ' + t.tujuan : ''), name: APP_NAME, htmlBody: html, body: teks });
}

// ---------- Dijalankan manual sekali oleh pemilik skrip ----------
function pasangPengingatDriver() {
  const ada = ScriptApp.getProjectTriggers().filter(x => x.getHandlerFunction() === PGT.HANDLER);
  if (ada.length) return 'Trigger sudah terpasang (' + ada.length + ').';
  ScriptApp.newTrigger(PGT.HANDLER).timeBased().everyMinutes(PGT.JEDA_TRIGGER).create();
  return 'Trigger dipasang: ' + PGT.HANDLER + ' tiap ' + PGT.JEDA_TRIGGER + ' menit.';
}

function hapusPengingatDriver() {
  let n = 0;
  ScriptApp.getProjectTriggers().forEach(x => { if (x.getHandlerFunction() === PGT.HANDLER) { ScriptApp.deleteTrigger(x); n++; } });
  return n + ' trigger dihapus.';
}

function ujiEmailPengingat() {
  const ke = Session.getActiveUser().getEmail() || Session.getEffectiveUser().getEmail();
  if (!ke) return 'Email akun Google tidak terbaca. Jalankan dari editor sebagai pemilik skrip.';
  pgtKirim_(ke, 'Driver Contoh', { jam: '08:00', tujuan: 'Surabaya (contoh)', keperluan: 'Rapat koordinasi', pemohon: 'Nama Pemohon', bagian: 'Perencanaan', hp: '081234567890', mobil: 'Innova', plat: 'N 1234 AB', penumpang: 3 }, 60);
  return 'Contoh email dikirim ke ' + ke;
}