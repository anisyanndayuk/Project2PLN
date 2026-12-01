// ==========================================
// BookTrip PLN - Pemohon.gs (Dashboard Pemohon: Beranda, Rating, Profil)
// Memakai fungsi bantu dari Kode.gs: bukaSheet_, bukaTabel_, getSesi, teks_, cariBaris_,
// tulis_, hashPassword_, cekPassword_, DAFTAR_BAGIAN, SESI_DETIK.
// ==========================================
// Header sheet lain (sesuai DB_PINJAM_MOBIL). Kolom yang belum ada ditambahkan otomatis di kanan.
const KOLOM_BOOKING = ['ID_BOOKING', 'WAKTU_PENGAJUAN', 'ID_PEMOHON', 'BAGIAN', 'WAKTU_BERANGKAT', 'WAKTU_TIBA_ESTIMASI',
  'TUJUAN', 'KEPERLUAN', 'JUMLAH_PENUMPANG', 'STATUS', 'ID_MOBIL', 'ID_DRIVER', 'ID_ADMIN', 'WAKTU_KEPUTUSAN', 'ALASAN_TOLAK', 'ALASAN_BATAL'];
const KOLOM_MOBIL = ['ID_MOBIL', 'PLAT', 'JENIS', 'KAPASITAS', 'ASAL', 'ID_DRIVER_TETAP', 'STATUS', 'KETERANGAN', 'KM_TERAKHIR'];
const KOLOM_DRIVER = ['ID_DRIVER', 'ID_PENGGUNA', 'JENIS_DRIVER', 'JENIS_SIM', 'MASA_BERLAKU_SIM', 'STATUS_AKUN'];
const KOLOM_RATING = ['ID_RATING', 'ID_BOOKING', 'ID_DRIVER', 'ID_PEMOHON', 'TANGGAL', 'NILAI', 'KOMENTAR'];
const KOLOM_PERJALANAN = ['ID_PERJALANAN', 'ID_BOOKING', 'JARAK_KM', 'DURASI_MENIT'];
const TZ = 'Asia/Jakarta';
const STATUS_AKTIF = ['Diajukan', 'Disetujui', 'Berjalan'];
const STATUS_BARU = 'Diajukan';             
const STATUS_BISA_BATAL = ['Diajukan'];     
const MAKS_PENUMPANG = 6;
const MIN_HARI_BOOKING = 2;   // minimal H-2
const BATAS_TELAT_MENIT = 60;   // dibatalkan otomatis bila belum berangkat lewat 60 menit dari jadwal
const NOTIF_HARI = 7;           // notifikasi tampil 7 hari
const ALASAN_OTOMATIS = 'Dibatalkan otomatis oleh sistem:';

// ==========================================
// DASHBOARD PEMOHON
// ==========================================
// (Daftar halaman & pemuat halaman ada di Kode.gs: HALAMAN dan loadPageContent)

function sesiPemohon_(sid) {
  var u = getSesi(sid);
  if (!(u && u.peran === 'Pemohon')) return null;
  bataskanOtomatis_(u);
  return u;
}

function teksBatas_() {
  var m = BATAS_TELAT_MENIT;
  return m % 60 === 0 ? (m / 60) + ' jam' : m + ' menit';
}

// Boleh dinilai: perjalanan Selesai, atau dibatalkan otomatis tetapi sudah punya driver
function bisaDinilai_(status, alasan, idDriver) {
  if (status === 'Selesai') return true;
  return status === 'Dibatalkan' && String(alasan).indexOf(ALASAN_OTOMATIS) === 0 && !!idDriver;
}

// Membatalkan booking milik pemohon ini yang jadwal berangkatnya sudah lewat batas.
// Dipanggil dari sesiPemohon_, jadi jalan di setiap halaman Pemohon (maksimal sekali per 60 detik).
function bataskanOtomatis_(u) {
  var cache = CacheService.getScriptCache(), kunci = 'auto_' + u.id;
  if (cache.get(kunci)) return;
  var lock = LockService.getScriptLock();
  try {
    if (!lock.tryLock(5000)) return;
    cache.put(kunci, '1', 60);
    var bk = bukaSheet_('BOOKING', KOLOM_BOOKING);
    var sekarang = Date.now();
    bk.data.forEach(function (r, i) {
      if (teks_(r[bk.h.ID_PEMOHON]) !== u.id) return;
      var st = teks_(r[bk.h.STATUS]) || STATUS_BARU;
      if (st !== 'Diajukan' && st !== 'Disetujui') return;   // Berjalan dan Selesai tidak disentuh
      var w = waktuBagian_(r[bk.h.WAKTU_BERANGKAT]);
      if (!w.tgl || !w.jam) return;
      var berangkat = Utilities.parseDate(w.tgl + ' ' + w.jam, TZ, 'yyyy-MM-dd HH:mm').getTime();
      if (sekarang <= berangkat + BATAS_TELAT_MENIT * 60000) return;
      tulis_(bk, i, 'STATUS', 'Dibatalkan');
      tulis_(bk, i, 'ALASAN_BATAL', ALASAN_OTOMATIS + (st === 'Disetujui'
        ? ' tidak ada keberangkatan lebih dari ' + teksBatas_() + ' dari jadwal.'
        : ' pengajuan tidak diproses sampai jadwal berangkat.'));
    });
  } catch (err) {
    Logger.log('bataskanOtomatis_: ' + err.message);   // gagal di sini tidak boleh merusak halaman
  } finally {
    try { lock.releaseLock(); } catch (x) {}
  }
}

// Memecah nilai tanggal-waktu (Date dari Sheets, atau teks) menjadi tanggal 'yyyy-MM-dd' dan jam 'HH:mm'
function waktuBagian_(v) {
  if (v instanceof Date) {
    return { tgl: Utilities.formatDate(v, TZ, 'yyyy-MM-dd'), jam: Utilities.formatDate(v, TZ, 'HH:mm') };
  }
  var s = teks_(v), m, dua = function (x) { return ('0' + x).slice(-2); };
  if ((m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{1,2}):(\d{2}))?/.exec(s))) {
    return { tgl: m[1] + '-' + m[2] + '-' + m[3], jam: m[4] ? dua(m[4]) + ':' + m[5] : '' };
  }
  if ((m = /^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})(?:[ ,]+(\d{1,2})[.:](\d{2}))?/.exec(s))) {   // dd/MM/yyyy
    return { tgl: m[3] + '-' + dua(m[2]) + '-' + dua(m[1]), jam: m[4] ? dua(m[4]) + ':' + m[5] : '' };
  }
  return { tgl: '', jam: '' };
}

function fmtWaktu_(v) {
  var w = waktuBagian_(v);
  return w.tgl ? w.tgl + (w.jam ? ' ' + w.jam : '') : '';
}

function ringkasBooking_(r, bk, mobil, driver) {
  var m = mobil[teks_(r[bk.h.ID_MOBIL])], d = driver[teks_(r[bk.h.ID_DRIVER])];
  var brk = waktuBagian_(r[bk.h.WAKTU_BERANGKAT]), tiba = waktuBagian_(r[bk.h.WAKTU_TIBA_ESTIMASI]);
  return {
    id: teks_(r[bk.h.ID_BOOKING]),
    tanggal: brk.tgl,
    jamBerangkat: brk.jam,
    jamTiba: tiba.jam,
    tujuan: teks_(r[bk.h.TUJUAN]),
    keperluan: teks_(r[bk.h.KEPERLUAN]),
    status: teks_(r[bk.h.STATUS]) || 'Diajukan',
    idDriver: teks_(r[bk.h.ID_DRIVER]),
    penumpang: Number(r[bk.h.JUMLAH_PENUMPANG]) || 0,
    bagian: teks_(r[bk.h.BAGIAN]),
    waktuPengajuan: fmtWaktu_(r[bk.h.WAKTU_PENGAJUAN]),
    waktuKeputusan: fmtWaktu_(r[bk.h.WAKTU_KEPUTUSAN]),
    alasanTolak: teks_(r[bk.h.ALASAN_TOLAK]),
    alasanBatal: teks_(r[bk.h.ALASAN_BATAL]),
    mobil: m || null,
    driver: d || null
  };
}

// Data Beranda: ringkasan, semua booking milik pemohon, perjalanan mendatang, perlu dinilai
function getBerandaPemohon(sid) {
  try {
    var u = sesiPemohon_(sid);
    if (!u) return { status: 'error', message: 'Sesi berakhir. Silakan masuk lagi.' };
    var bk = bukaSheet_('BOOKING', KOLOM_BOOKING);
    var mb = bukaSheet_('MOBIL', KOLOM_MOBIL);
    var dr = bukaSheet_('DRIVER', KOLOM_DRIVER);
    var rt = bukaSheet_('RATING', KOLOM_RATING);
    var pg = bukaTabel_();

    var mobil = {};
    mb.data.forEach(function (r) {
      mobil[teks_(r[mb.h.ID_MOBIL])] = { nama: teks_(r[mb.h.JENIS]), plat: teks_(r[mb.h.PLAT]), ket: teks_(r[mb.h.KETERANGAN]) };
    });

    // ID_DRIVER di BOOKING -> sheet DRIVER -> ID_PENGGUNA -> nama & no HP di PENGGUNA
    var pengguna = {};
    pg.data.forEach(function (r) {
      pengguna[teks_(r[pg.h.ID_PENGGUNA])] = { nama: teks_(r[pg.h.NAMA]), noHp: teks_(r[pg.h.NO_HP]), peran: teks_(r[pg.h.PERAN]) };
    });
    var driver = {};
    dr.data.forEach(function (r) {
      var p = pengguna[teks_(r[dr.h.ID_PENGGUNA])];
      if (p) driver[teks_(r[dr.h.ID_DRIVER])] = { nama: p.nama, noHp: p.noHp };
    });
    Object.keys(pengguna).forEach(function (id) {   // cadangan: ID_DRIVER berisi langsung ID akun driver
      if (pengguna[id].peran === 'Driver' && !driver[id]) driver[id] = { nama: pengguna[id].nama, noHp: pengguna[id].noHp };
    });

    var sudahDinilai = {};
    rt.data.forEach(function (r) {
      if (teks_(r[rt.h.ID_PEMOHON]) === u.id) sudahDinilai[teks_(r[rt.h.ID_BOOKING])] = true;
    });

    var milikku = [];
    bk.data.forEach(function (r, i) {
      if (teks_(r[bk.h.ID_PEMOHON]) !== u.id) return;
      var b = ringkasBooking_(r, bk, mobil, driver);
      b._urut = b.tanggal + ' ' + b.jamBerangkat + ' ' + ('00000' + i).slice(-5);
      milikku.push(b);
    });
    milikku.sort(function (a, b) { return a._urut > b._urut ? 1 : -1; });

    var hariIni = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
    var terdekat = function (daftar) { return daftar.sort(function (a, b) { return a._urut > b._urut ? 1 : -1; })[0]; };
    var mendatang = terdekat(milikku.filter(function (b) { return b.status === 'Berjalan'; })) ||
      terdekat(milikku.filter(function (b) { return b.status === 'Disetujui' && b.tanggal >= hariIni; })) || null;
    var perluDinilai = milikku.filter(function (b) { return bisaDinilai_(b.status, b.alasanBatal, b.idDriver) && !sudahDinilai[b.id]; });

    var batasNotif = Utilities.formatDate(new Date(Date.now() - NOTIF_HARI * 86400000), TZ, 'yyyy-MM-dd');
    var batalOtomatis = milikku.filter(function (b) {
      return b.status === 'Dibatalkan' && b.alasanBatal.indexOf(ALASAN_OTOMATIS) === 0 && b.tanggal >= batasNotif;
    });

    return {
      status: 'success',
      hariIni: hariIni,
      ringkasan: {
        aktif: milikku.filter(function (b) { return b.status === 'Berjalan'; }).length,
        menunggu: milikku.filter(function (b) { return b.status === 'Diajukan'; }).length,
        perluDinilai: perluDinilai.length
      },
      booking: milikku.slice(0, 200),
      mendatang: mendatang,
      perluDinilai: perluDinilai.slice(0, 10),
      batalOtomatis: batalOtomatis.slice(0, 10)
    };
  } catch (err) {
    return { status: 'error', message: 'Gagal memuat data: ' + err.message };
  }
}

// Kirim ulasan untuk perjalanan yang sudah selesai (disimpan ke sheet RATING)
function kirimRating(sid, idBooking, bintang, komentar) {
  var lock = LockService.getScriptLock();
  try {
    var u = sesiPemohon_(sid);
    if (!u) return { status: 'error', message: 'Sesi berakhir. Silakan masuk lagi.' };
    bintang = Number(bintang);
    if (!(bintang >= 1 && bintang <= 5) || bintang % 1 !== 0) return { status: 'error', message: 'Pilih 1 sampai 5 bintang.' };
    lock.waitLock(15000);
    var bk = bukaSheet_('BOOKING', KOLOM_BOOKING);
    var rt = bukaSheet_('RATING', KOLOM_RATING);
    var i = cariBaris_(bk, 'ID_BOOKING', idBooking);
    if (i === -1 || teks_(bk.data[i][bk.h.ID_PEMOHON]) !== u.id) return { status: 'error', message: 'Booking tidak ditemukan.' };
    if (!bisaDinilai_(teks_(bk.data[i][bk.h.STATUS]), teks_(bk.data[i][bk.h.ALASAN_BATAL]), teks_(bk.data[i][bk.h.ID_DRIVER]))) {
      return { status: 'error', message: 'Perjalanan ini belum bisa dinilai.' };
    }
    if (rt.data.some(function (r) { return teks_(r[rt.h.ID_BOOKING]) === teks_(idBooking); })) {
      return { status: 'error', message: 'Perjalanan ini sudah dinilai.' };
    }
    var maks = 0;
    rt.data.forEach(function (r) {
      var n = parseInt(teks_(r[rt.h.ID_RATING]).replace(/\D/g, ''), 10);
      if (!isNaN(n) && n > maks) maks = n;
    });
    var row = new Array(rt.lebar).fill('');
    row[rt.h.ID_RATING] = 'RTG' + ('000' + (maks + 1)).slice(-3);
    row[rt.h.ID_BOOKING] = teks_(idBooking);
    row[rt.h.ID_DRIVER] = teks_(bk.data[i][bk.h.ID_DRIVER]);
    row[rt.h.ID_PEMOHON] = u.id;
    row[rt.h.TANGGAL] = new Date();
    row[rt.h.NILAI] = bintang;
    row[rt.h.KOMENTAR] = teks_(komentar).slice(0, 500);
    rt.sheet.appendRow(row);
    return { status: 'success', message: 'Terima kasih, penilaian terkirim.' };
  } catch (err) {
    return { status: 'error', message: 'Gagal mengirim penilaian: ' + err.message };
  } finally {
    try { lock.releaseLock(); } catch (x) {}
  }
}

// ==========================================
// PROFIL (popover di header)
// ==========================================
function simpanProfil(sid, nama, email, bagian) {
  try {
    var u = sesiPemohon_(sid);
    if (!u) return { status: 'error', message: 'Sesi berakhir. Silakan masuk lagi.' };
    nama = teks_(nama); email = teks_(email); bagian = teks_(bagian);
    if (!nama) return { status: 'error', message: 'Nama lengkap wajib diisi.' };
    if (/\d/.test(nama)) return { status: 'error', message: 'Nama lengkap tidak boleh mengandung angka.' };
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { status: 'error', message: 'Format email tidak valid.' };
    if (DAFTAR_BAGIAN.indexOf(bagian) === -1) return { status: 'error', message: 'Pilih bagian / unit kerja.' };
    var t = bukaTabel_();
    var i = cariBaris_(t, 'ID_PENGGUNA', u.id);
    if (i === -1) return { status: 'error', message: 'Akun tidak ditemukan.' };
    var j = cariBaris_(t, 'EMAIL', email);
    if (j !== -1 && j !== i) return { status: 'error', message: 'Email sudah dipakai akun lain.' };
    tulis_(t, i, 'NAMA', nama);
    tulis_(t, i, 'EMAIL', email);
    tulis_(t, i, 'BAGIAN', bagian);
    u.nama = nama; u.email = email; u.bagian = bagian;
    CacheService.getScriptCache().put('sesi_' + sid, JSON.stringify(u), SESI_DETIK);
    return { status: 'success', message: 'Profil diperbarui.', user: u };
  } catch (err) {
    return { status: 'error', message: 'Gagal menyimpan: ' + err.message };
  }
}

function ubahPassword(sid, lama, baru) {
  try {
    var u = sesiPemohon_(sid);
    if (!u) return { status: 'error', message: 'Sesi berakhir. Silakan masuk lagi.' };
    if (!baru || String(baru).length < 8) return { status: 'error', message: 'Password baru minimal 8 karakter.' };
    var t = bukaTabel_();
    var i = cariBaris_(t, 'ID_PENGGUNA', u.id);
    if (i === -1) return { status: 'error', message: 'Akun tidak ditemukan.' };
    if (!cekPassword_(String(lama), t.data[i][t.h.PASSWORD])) return { status: 'error', message: 'Password lama salah.' };
    tulis_(t, i, 'PASSWORD', hashPassword_(String(baru)));
    return { status: 'success', message: 'Password berhasil diubah.' };
  } catch (err) {
    return { status: 'error', message: 'Gagal mengubah password: ' + err.message };
  }
}


// ==========================================
// BUAT BOOKING
// ==========================================
function buatBooking(sid, tanggal, jamBerangkat, jamTiba, tujuan, keperluan, jumlah) {
  var lock = LockService.getScriptLock();
  try {
    var u = sesiPemohon_(sid);
    if (!u) return { status: 'error', message: 'Sesi berakhir. Silakan masuk lagi.' };

    tanggal = teks_(tanggal); jamBerangkat = teks_(jamBerangkat); jamTiba = teks_(jamTiba);
    tujuan = teks_(tujuan); keperluan = teks_(keperluan); jumlah = Number(jumlah);

    if (!tanggal || !jamBerangkat || !jamTiba || !tujuan || !keperluan) return { status: 'error', message: 'Semua kolom wajib diisi.' };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(tanggal) || !/^\d{2}:\d{2}$/.test(jamBerangkat) || !/^\d{2}:\d{2}$/.test(jamTiba)) {
      return { status: 'error', message: 'Format tanggal atau jam tidak valid.' };
    }
    var berangkat = Utilities.parseDate(tanggal + ' ' + jamBerangkat, TZ, 'yyyy-MM-dd HH:mm');
    var tiba = Utilities.parseDate(tanggal + ' ' + jamTiba, TZ, 'yyyy-MM-dd HH:mm');
    if (Utilities.formatDate(berangkat, TZ, 'yyyy-MM-dd') !== tanggal) return { status: 'error', message: 'Tanggal tidak valid.' };

    var tglMin = Utilities.formatDate(new Date(Date.now() + MIN_HARI_BOOKING * 86400000), TZ, 'yyyy-MM-dd');
    if (tanggal < tglMin) return { status: 'error', message: 'Pengajuan minimal H-' + MIN_HARI_BOOKING + ' sebelum keberangkatan.' };
    if (tiba <= berangkat) return { status: 'error', message: 'Estimasi jam tiba harus setelah jam berangkat.' };
    if (tujuan.length > 150 || keperluan.length > 100) return { status: 'error', message: 'Tujuan atau keperluan terlalu panjang.' };
    if (!(jumlah >= 1 && jumlah <= MAKS_PENUMPANG) || jumlah % 1 !== 0) {
      return { status: 'error', message: 'Jumlah penumpang 1 sampai ' + MAKS_PENUMPANG + ' orang.' };
    }

    lock.waitLock(15000);
    var bk = bukaSheet_('BOOKING', KOLOM_BOOKING);
    var maks = 0;
    bk.data.forEach(function (r) {
      var n = parseInt(teks_(r[bk.h.ID_BOOKING]).replace(/\D/g, ''), 10);
      if (!isNaN(n) && n > maks) maks = n;
    });
    var id = 'BKG' + ('000' + (maks + 1)).slice(-3);

    var row = new Array(bk.lebar).fill('');
    row[bk.h.ID_BOOKING] = id;
    row[bk.h.WAKTU_PENGAJUAN] = new Date();
    row[bk.h.ID_PEMOHON] = u.id;
    row[bk.h.BAGIAN] = u.bagian;
    row[bk.h.WAKTU_BERANGKAT] = berangkat;
    row[bk.h.WAKTU_TIBA_ESTIMASI] = tiba;
    row[bk.h.TUJUAN] = tujuan;
    row[bk.h.KEPERLUAN] = keperluan;
    row[bk.h.JUMLAH_PENUMPANG] = jumlah;
    row[bk.h.STATUS] = STATUS_BARU;
    bk.sheet.appendRow(row);
    return { status: 'success', message: 'Booking ' + id + ' berhasil diajukan.', id: id };
  } catch (err) {
    return { status: 'error', message: 'Gagal mengajukan booking: ' + err.message };
  } finally {
    try { lock.releaseLock(); } catch (x) {}
  }
}

// Pemohon hanya boleh membatalkan sebelum booking disetujui (untuk halaman Booking Saya nanti)
function batalkanBooking(sid, idBooking, alasan) {
  var lock = LockService.getScriptLock();
  try {
    var u = sesiPemohon_(sid);
    if (!u) return { status: 'error', message: 'Sesi berakhir. Silakan masuk lagi.' };
    lock.waitLock(15000);
    var bk = bukaSheet_('BOOKING', KOLOM_BOOKING);
    var i = cariBaris_(bk, 'ID_BOOKING', idBooking);
    if (i === -1 || teks_(bk.data[i][bk.h.ID_PEMOHON]) !== u.id) return { status: 'error', message: 'Booking tidak ditemukan.' };
    var st = teks_(bk.data[i][bk.h.STATUS]) || STATUS_BARU;
    if (STATUS_BISA_BATAL.indexOf(st) === -1) {
      return { status: 'error', message: 'Booking dengan status ' + st + ' tidak bisa dibatalkan.' };
    }
    tulis_(bk, i, 'STATUS', 'Dibatalkan');
    tulis_(bk, i, 'ALASAN_BATAL', teks_(alasan).slice(0, 300));
    return { status: 'success', message: 'Booking dibatalkan.' };
  } catch (err) {
    return { status: 'error', message: 'Gagal membatalkan: ' + err.message };
  } finally {
    try { lock.releaseLock(); } catch (x) {}
  }
}

// Peta mobil & driver (sama seperti di getBerandaPemohon)
function petaMobilDriver_() {
  var mb = bukaSheet_('MOBIL', KOLOM_MOBIL);
  var dr = bukaSheet_('DRIVER', KOLOM_DRIVER);
  var pg = bukaTabel_();
  var mobil = {}, pengguna = {}, driver = {};
  mb.data.forEach(function (r) {
    mobil[teks_(r[mb.h.ID_MOBIL])] = { nama: teks_(r[mb.h.JENIS]), plat: teks_(r[mb.h.PLAT]), ket: teks_(r[mb.h.KETERANGAN]) };
  });
  pg.data.forEach(function (r) {
    pengguna[teks_(r[pg.h.ID_PENGGUNA])] = { nama: teks_(r[pg.h.NAMA]), noHp: teks_(r[pg.h.NO_HP]), peran: teks_(r[pg.h.PERAN]) };
  });
  dr.data.forEach(function (r) {
    var p = pengguna[teks_(r[dr.h.ID_PENGGUNA])];
    if (p) driver[teks_(r[dr.h.ID_DRIVER])] = { nama: p.nama, noHp: p.noHp };
  });
  Object.keys(pengguna).forEach(function (id) {
    if (pengguna[id].peran === 'Driver' && !driver[id]) driver[id] = { nama: pengguna[id].nama, noHp: pengguna[id].noHp };
  });
  return { mobil: mobil, driver: driver };
}

// Data halaman Riwayat & Rating: booking Selesai / Ditolak / Dibatalkan milik pemohon + jarak, durasi, rating
function getRiwayatPemohon(sid) {
  try {
    var u = sesiPemohon_(sid);
    if (!u) return { status: 'error', message: 'Sesi berakhir. Silakan masuk lagi.' };
    var bk = bukaSheet_('BOOKING', KOLOM_BOOKING);
    var rt = bukaSheet_('RATING', KOLOM_RATING);
    var pj = bukaSheet_('PERJALANAN', KOLOM_PERJALANAN);
    var peta = petaMobilDriver_();

    var rating = {};
    rt.data.forEach(function (r) {
      if (teks_(r[rt.h.ID_PEMOHON]) !== u.id) return;
      rating[teks_(r[rt.h.ID_BOOKING])] = {
        nilai: Number(r[rt.h.NILAI]) || 0,
        komentar: teks_(r[rt.h.KOMENTAR]),
        tanggal: fmtWaktu_(r[rt.h.TANGGAL])
      };
    });

    var trip = {};
    pj.data.forEach(function (r) {
      trip[teks_(r[pj.h.ID_BOOKING])] = { jarak: Number(r[pj.h.JARAK_KM]) || 0, durasi: Number(r[pj.h.DURASI_MENIT]) || 0 };
    });

    var arsip = ['Selesai', 'Ditolak', 'Dibatalkan'];
    var daftar = [];
    bk.data.forEach(function (r, i) {
      if (teks_(r[bk.h.ID_PEMOHON]) !== u.id) return;
      var b = ringkasBooking_(r, bk, peta.mobil, peta.driver);
      if (arsip.indexOf(b.status) === -1) return;
      var t = trip[b.id] || {};
      b.jarak = t.jarak || 0;
      b.durasi = t.durasi || 0;
      b.rating = rating[b.id] || null;
      b._urut = b.tanggal + ' ' + b.jamBerangkat + ' ' + ('00000' + i).slice(-5);
      daftar.push(b);
    });
    // Perjalanan Selesai di atas, lalu Ditolak/Dibatalkan. Di tiap kelompok, tanggal paling awal dulu.
    daftar.sort(function (a, b) {
      var ka = a.status === 'Selesai' ? 0 : 1, kb = b.status === 'Selesai' ? 0 : 1;
      if (ka !== kb) return ka - kb;
      return a._urut > b._urut ? 1 : -1;
    });

    return { status: 'success', booking: daftar.slice(0, 500) };
  } catch (err) {
    return { status: 'error', message: 'Gagal memuat riwayat: ' + err.message };
  }
}

// Ringkasan status booking milik pemohon, dipanggil berkala dari PemohonApp.html untuk notifikasi
function cekStatusPemohon(sid) {
  try {
    var u = sesiPemohon_(sid);   // sekaligus membatalkan otomatis booking yang lewat jadwal
    if (!u) return { status: 'error', message: 'Sesi berakhir.' };
    var bk = bukaSheet_('BOOKING', KOLOM_BOOKING);
    var daftar = [];
    bk.data.forEach(function (r) {
      if (teks_(r[bk.h.ID_PEMOHON]) !== u.id) return;
      var brk = waktuBagian_(r[bk.h.WAKTU_BERANGKAT]), tiba = waktuBagian_(r[bk.h.WAKTU_TIBA_ESTIMASI]);
      daftar.push({
        id: teks_(r[bk.h.ID_BOOKING]),
        tanggal: brk.tgl,
        jamBerangkat: brk.jam,
        jamTiba: tiba.jam,
        tujuan: teks_(r[bk.h.TUJUAN]),
        status: teks_(r[bk.h.STATUS]) || STATUS_BARU,
        alasanTolak: teks_(r[bk.h.ALASAN_TOLAK]),
        alasanBatal: teks_(r[bk.h.ALASAN_BATAL])
      });
    });
    return { status: 'success', booking: daftar };
  } catch (err) {
    return { status: 'error', message: err.message };
  }

  // ==========================================
// NOTIFIKASI LONCENG PEMOHON
// Dihitung dari sheet setiap kali dimuat. Format item: { j: judul, s: isi, w: warna }
// ==========================================
var BULAN_ID_ = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

function tglIndo_(tgl, jam) {
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(tgl || '');
  if (!m) return '-';
  return Number(m[3]) + ' ' + BULAN_ID_[Number(m[2]) - 1] + ' ' + m[1] + (jam ? ' ' + jam : '');
}

function getNotifikasiPemohon(sid) {
  try {
    var u = sesiPemohon_(sid);
    if (!u) return { status: 'error', message: 'Sesi berakhir.' };
    var bk = bukaSheet_('BOOKING', KOLOM_BOOKING);
    var rt = bukaSheet_('RATING', KOLOM_RATING);

    var sudahDinilai = {};
    rt.data.forEach(function (r) {
      if (teks_(r[rt.h.ID_PEMOHON]) === u.id) sudahDinilai[teks_(r[rt.h.ID_BOOKING])] = true;
    });

    var batas = Utilities.formatDate(new Date(Date.now() - NOTIF_HARI * 86400000), TZ, 'yyyy-MM-dd');
    var daftar = [], menunggu = 0, perluDinilai = 0;
    var tambah = function (urutan, warna, judul, isi) { daftar.push({ urutan: urutan, w: warna, j: judul, s: isi }); };

    bk.data.forEach(function (r) {
      if (teks_(r[bk.h.ID_PEMOHON]) !== u.id) return;
      var id = teks_(r[bk.h.ID_BOOKING]);
      var st = teks_(r[bk.h.STATUS]) || STATUS_BARU;
      var alasanBatal = teks_(r[bk.h.ALASAN_BATAL]);
      var brk = waktuBagian_(r[bk.h.WAKTU_BERANGKAT]);

      if (bisaDinilai_(st, alasanBatal, teks_(r[bk.h.ID_DRIVER])) && !sudahDinilai[id]) perluDinilai++;
      if (st === 'Diajukan') { menunggu++; return; }
      if (!brk.tgl || brk.tgl < batas) return;   // hanya 7 hari terakhir

      var isi = teks_(r[bk.h.TUJUAN]) + ', ' + tglIndo_(brk.tgl, brk.jam);
      if (st === 'Berjalan') {
        tambah(1, 'biru', 'Berjalan', isi + ' (perjalanan sedang berlangsung)');
      } else if (st === 'Ditolak') {
        var at = teks_(r[bk.h.ALASAN_TOLAK]);
        tambah(3, 'merah', 'Ditolak', isi + (at ? ' (' + at + ')' : ''));
      } else if (st === 'Disetujui') {
        tambah(4, 'hijau', 'Disetujui', isi + ' (mobil dan driver sudah ditentukan)');
      } else if (st === 'Dibatalkan') {
        var ket = '';
        if (alasanBatal.indexOf(ALASAN_OTOMATIS) === 0) ket = alasanBatal.substring(ALASAN_OTOMATIS.length).trim();
        else if (/^dibatalkan admin/i.test(alasanBatal)) ket = 'oleh admin: ' + alasanBatal.replace(/^dibatalkan admin:\s*/i, '');
        else return;   // dibatalkan sendiri oleh pemohon: tidak perlu diberi tahu
        tambah(6, 'abu', 'Dibatalkan', isi + (ket ? ' (' + ket + ')' : ''));
      }
    });

    if (perluDinilai) tambah(2, 'merah', 'Perlu dinilai', perluDinilai + ' perjalanan menunggu penilaian Anda');
    if (menunggu) tambah(5, 'kuning', 'Menunggu', menunggu + ' pengajuan menunggu persetujuan admin');

    daftar.sort(function (a, b) { return a.urutan - b.urutan; });
    return { status: 'success', daftar: daftar };
  } catch (err) {
    return { status: 'error', message: err.message };
  }
}
}