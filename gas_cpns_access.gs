// =========================================================================
// FILE: gas_cpns_access.gs
// Tempelkan kode ini ke Google Apps Script (Code.gs) project Diginus Store.
// Lalu di fungsi doPost(e), tambahkan pemanggilan handleCpnsAction_(action, payload)
// sebelum blok "Action tidak dikenal":
//
//   if (action && action.indexOf('cpns') === 0) {
//     return jsonResponse_(handleCpnsAction_(action, payload));
//   }
//
// Catatan: jika di Code.gs kamu fungsi helper return JSON bernama berbeda
// (misal ContentService.createTextOutput(JSON.stringify(...))), sesuaikan baris return di atas.
// =========================================================================

var CPNS_SHEET_NAME = 'Akses_CPNS';

/**
 * Validasi kunci admin.
 * Mengambil dari Script Property 'ADMIN_KEY' jika ada, atau fallback ke kunci admin bawaan.
 * Disarankan set Script Property ADMIN_KEY di Project Settings Apps Script.
 */
function isValidCpnsAdminKey_(kunciAdmin) {
  var props = PropertiesService.getScriptProperties();
  var configuredKey = props.getProperty('ADMIN_KEY') || 'ADMINROHIM';
  return String(kunciAdmin || '').trim() === String(configuredKey).trim();
}

function getOrCreateCpnsSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(CPNS_SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(CPNS_SHEET_NAME);
    var headers = [
      'Email',
      'Nama',
      'Catatan',
      'Status',
      'DitambahkanPada',
      'TerakhirAkses',
      'JumlahAkses'
    ];
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.getRange(1, 1, 1, headers.length)
      .setFontWeight('bold')
      .setBackground('#0f172a')
      .setFontColor('#ffffff');
    sheet.setFrozenRows(1);
    sheet.autoResizeColumns(1, headers.length);
  }
  return sheet;
}

function normalizeCpnsEmail_(email) {
  return String(email || '').trim().toLowerCase();
}

function formatIsoNow_() {
  return Utilities.formatDate(new Date(), Session.getScriptTimeZone() || 'Asia/Jakarta', 'yyyy-MM-dd HH:mm:ss');
}

function handleCpnsAction_(action, payload) {
  payload = payload || {};
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);

  try {
    var sheet = getOrCreateCpnsSheet_();
    var lastRow = sheet.getLastRow();
    var rows = lastRow > 1 ? sheet.getRange(2, 1, lastRow - 1, 7).getValues() : [];

    // 1. VERIFIKASI EMAIL PEMBELI
    if (action === 'cpnsVerifyEmail') {
      var email = normalizeCpnsEmail_(payload.email);
      if (!email) {
        return { status: 'ERROR', message: 'Email wajib diisi.' };
      }

      for (var i = 0; i < rows.length; i++) {
        var rowEmail = normalizeCpnsEmail_(rows[i][0]);
        var rowStatus = String(rows[i][3] || 'Aktif').trim();
        if (rowEmail === email) {
          if (rowStatus.toLowerCase() !== 'aktif') {
            return {
              status: 'ERROR',
              code: 'SUSPENDED',
              message: 'Akses untuk email ini sedang dinonaktifkan oleh Admin.'
            };
          }

          var rowNumber = i + 2;
          var nowStr = formatIsoNow_();
          var prevCount = Number(rows[i][6] || 0);
          sheet.getRange(rowNumber, 6).setValue(nowStr);
          sheet.getRange(rowNumber, 7).setValue(prevCount + 1);

          return {
            status: 'SUCCESS',
            message: 'Akses terverifikasi.',
            user: {
              email: rowEmail,
              nama: String(rows[i][1] || ''),
              catatan: String(rows[i][2] || ''),
              status: rowStatus
            }
          };
        }
      }

      return {
        status: 'ERROR',
        code: 'NOT_FOUND',
        message: 'Email "' + email + '" belum terdaftar. Hubungi Admin Diginus Store untuk aktivasi akses.'
      };
    }

    // Semua action berikut wajib Kunci Admin
    if (!isValidCpnsAdminKey_(payload.kunciAdmin)) {
      return { status: 'ERROR', code: 'INVALID_ADMIN_KEY', message: 'Kunci Admin tidak valid.' };
    }

    // 2. LIST SEMUA EMAIL AKSES (ADMIN)
    if (action === 'cpnsAdminList') {
      var list = [];
      var aktifCount = 0;
      var nonaktifCount = 0;
      var totalAkses = 0;

      for (var j = 0; j < rows.length; j++) {
        var itemEmail = normalizeCpnsEmail_(rows[j][0]);
        if (!itemEmail) continue;
        var st = String(rows[j][3] || 'Aktif').trim();
        var count = Number(rows[j][6] || 0);
        if (st.toLowerCase() === 'aktif') aktifCount++;
        else nonaktifCount++;
        totalAkses += count;

        list.push({
          email: itemEmail,
          nama: String(rows[j][1] || ''),
          catatan: String(rows[j][2] || ''),
          status: st,
          ditambahkanPada: String(rows[j][4] || ''),
          terakhirAkses: String(rows[j][5] || ''),
          jumlahAkses: count
        });
      }

      list.reverse(); // Terbaru di atas

      return {
        status: 'SUCCESS',
        list: list,
        stats: {
          total: list.length,
          aktif: aktifCount,
          nonaktif: nonaktifCount,
          totalAkses: totalAkses
        }
      };
    }

    // 3. TAMBAH 1 ATAU BANYAK EMAIL SEKALIGUS (ADMIN)
    if (action === 'cpnsAdminAdd') {
      var emails = payload.emails || [];
      var nama = String(payload.nama || '').trim();
      var catatan = String(payload.catatan || '').trim();
      var now = formatIsoNow_();

      var existingMap = {};
      for (var k = 0; k < rows.length; k++) {
        var ex = normalizeCpnsEmail_(rows[k][0]);
        if (ex) existingMap[ex] = k + 2; // row number
      }

      var added = 0;
      var reactivated = 0;
      var skipped = 0;
      var newRows = [];

      for (var m = 0; m < emails.length; m++) {
        var targetEmail = normalizeCpnsEmail_(emails[m]);
        if (!targetEmail) continue;

        if (existingMap[targetEmail]) {
          var rNum = existingMap[targetEmail];
          var curStatus = String(sheet.getRange(rNum, 4).getValue() || '').trim();
          if (curStatus.toLowerCase() !== 'aktif') {
            sheet.getRange(rNum, 4).setValue('Aktif');
            reactivated++;
          } else {
            skipped++;
          }
          if (nama) sheet.getRange(rNum, 2).setValue(nama);
          if (catatan) sheet.getRange(rNum, 3).setValue(catatan);
        } else {
          newRows.push([targetEmail, nama, catatan, 'Aktif', now, '-', 0]);
          existingMap[targetEmail] = true;
          added++;
        }
      }

      if (newRows.length > 0) {
        sheet.getRange(sheet.getLastRow() + 1, 1, newRows.length, 7).setValues(newRows);
      }

      return {
        status: 'SUCCESS',
        message: added + ' email ditambahkan' +
          (reactivated ? ', ' + reactivated + ' diaktifkan ulang' : '') +
          (skipped ? ', ' + skipped + ' sudah aktif' : '') + '.',
        added: added,
        reactivated: reactivated,
        skipped: skipped
      };
    }

    // 4. UPDATE STATUS / HAPUS EMAIL (ADMIN)
    if (action === 'cpnsAdminUpdate') {
      var target = normalizeCpnsEmail_(payload.email);
      var newStatus = String(payload.status || '').trim();

      for (var p = 0; p < rows.length; p++) {
        if (normalizeCpnsEmail_(rows[p][0]) === target) {
          var rowIdx = p + 2;
          if (newStatus === 'HAPUS') {
            sheet.deleteRow(rowIdx);
            return { status: 'SUCCESS', message: 'Email ' + target + ' berhasil dihapus.' };
          }
          var normalizedStatus = newStatus.toLowerCase() === 'aktif' ? 'Aktif' : 'Nonaktif';
          sheet.getRange(rowIdx, 4).setValue(normalizedStatus);
          return { status: 'SUCCESS', message: 'Status ' + target + ' diubah menjadi ' + normalizedStatus + '.' };
        }
      }

      return { status: 'ERROR', message: 'Email tidak ditemukan.' };
    }

    return { status: 'ERROR', message: 'Action CPNS tidak dikenali.' };
  } finally {
    lock.releaseLock();
  }
}
