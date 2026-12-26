# Panduan: `sock.chatModify` dan fitur tambahan (base 7.2.0)

Semua contoh memakai `sock` hasil `makeWASocket(...)`. Belum diuji ke WhatsApp asli; jalankan dulu di akun uji.
JID: personal `628xxx@s.whatsapp.net` (atau `@lid`), grup `xxx@g.us`.

```js
import makeWASocket from '@kelvdra/baileys'
const sock = makeWASocket({ /* auth, dll */ })
```

---

## 1. `chatModify(mod, jid)`

Bentuk: `await sock.chatModify(<modifikasi>, jid)`. Perubahan disinkronkan lewat app-state, jadi ikut muncul di semua perangkat tertaut.

### 1.1 Argumen `lastMessages`
`archive`, `markRead`, `clear`, dan `delete` butuh `lastMessages`: pesan terakhir di chat itu, atau sebuah range.

```js
const lastMessages = [{ key: msg.key, messageTimestamp: msg.messageTimestamp }]
// untuk pesan grup dari orang lain, key.participant wajib ada
```

Cara lain: kirim range langsung, `{ lastMessageTimestamp: 1735000000 }`.
Pesan tanpa `key.id`, `key.remoteJid`, atau `messageTimestamp` akan melempar error 400.

### 1.2 Daftar modifikasi

```js
// Arsip / buka arsip
await sock.chatModify({ archive: true,  lastMessages }, jid)
await sock.chatModify({ archive: false, lastMessages }, jid)

// Tandai sudah dibaca / belum dibaca
await sock.chatModify({ markRead: true,  lastMessages }, jid)
await sock.chatModify({ markRead: false, lastMessages }, jid)

// Pin / unpin
await sock.chatModify({ pin: true },  jid)
await sock.chatModify({ pin: false }, jid)

// Bisukan chat. Isi = waktu berakhir (ms epoch). null = aktifkan lagi.
await sock.chatModify({ mute: Date.now() + 8 * 60 * 60 * 1000 }, jid) // 8 jam
await sock.chatModify({ mute: null }, jid)

// Bintangi / lepas bintang pesan
await sock.chatModify({ star: { messages: [{ id: msg.key.id, fromMe: msg.key.fromMe }], star: true } }, jid)

// Hapus chat (isi chat + dari daftar)
await sock.chatModify({ delete: true, lastMessages }, jid)

// Kosongkan isi chat (chat tetap ada)
await sock.chatModify({ clear: true, lastMessages }, jid)
//   opsi baru:
await sock.chatModify({ clear: true, lastMessages, deleteStarred: false }, jid) // pesan berbintang dipertahankan
await sock.chatModify({ clear: true, lastMessages, deleteMedia: true }, jid)    // sekalian hapus media di perangkat

// Hapus satu pesan "untuk saya"
await sock.chatModify({
  deleteForMe: { deleteMedia: false, key: msg.key, timestamp: Number(msg.messageTimestamp) }
}, jid)
// pesan grup dari orang lain: key.participant ikut dimasukkan ke index otomatis

// BARU: kunci / buka kunci chat (Chat Lock)
await sock.chatModify({ lock: true  }, jid)
await sock.chatModify({ lock: false }, jid)

// BARU: bisukan / aktifkan status (story) milik satu user. jid = jid user, bukan grup
await sock.chatModify({ userStatusMute: true  }, '628xxx@s.whatsapp.net')
await sock.chatModify({ userStatusMute: false }, '628xxx@s.whatsapp.net')

// Khusus grup: bagikan riwayat pesan terbaru ke member baru secara default
await sock.chatModify({ groupHistoryToggle: true }, groupJid)

// Nama tampilan akun (push name). jid dikosongkan
await sock.chatModify({ pushNameSetting: 'Nama Baru' }, '')

// Matikan pratinjau tautan (privasi). jid dikosongkan
await sock.chatModify({ disableLinkPreviews: { isPreviewsDisabled: true } }, '')

// Kontak (simpan / ubah / hapus)
await sock.chatModify({ contact: { fullName: 'Budi', firstName: 'Budi' } }, jid)
await sock.chatModify({ contact: null }, jid)
```

### 1.3 Label dan balasan cepat (WhatsApp Business)

```js
await sock.chatModify({ addLabel: { id: '1', name: 'Pelanggan', color: 3 } }, '')
await sock.chatModify({ addChatLabel: { labelId: '1' } }, jid)
await sock.chatModify({ removeChatLabel: { labelId: '1' } }, jid)
await sock.chatModify({ addMessageLabel: { labelId: '1', messageId: msg.key.id } }, jid)
await sock.chatModify({ removeMessageLabel: { labelId: '1', messageId: msg.key.id } }, jid)

await sock.chatModify({ quickReply: { shortcut: 'halo', message: 'Halo, ada yang bisa dibantu?', timestamp: String(Math.floor(Date.now()/1000)) } }, '')
```

### 1.4 Helper yang membungkus `chatModify`

```js
await sock.star(jid, [{ id: msg.key.id, fromMe: msg.key.fromMe }], true)
await sock.updateDisableLinkPreviewsPrivacy(true)
await sock.addOrEditContact(jid, { fullName: 'Budi' })
await sock.removeContact(jid)
await sock.addLabel(jid, { id: '1', name: 'VIP', color: 2 })
await sock.addChatLabel(jid, '1');   await sock.removeChatLabel(jid, '1')
await sock.addMessageLabel(jid, msg.key.id, '1');  await sock.removeMessageLabel(jid, msg.key.id, '1')
await sock.addOrEditQuickReply({ shortcut: 'tks', message: 'Terima kasih!', timestamp: '1735000000' })
await sock.removeQuickReply('1735000000')
```

### 1.5 Helper baru (dari konsep zapo-js)

```js
// Kunci chat. Otomatis unpin + unarchive dulu (perilaku zapo-js).
await sock.chatLock(jid, true)
await sock.chatLock(jid, true, { clearPinArchive: false }) // kunci saja
await sock.chatLock(jid, false)

// Bisukan status satu user
await sock.userStatusMute('628xxx@s.whatsapp.net', true)
await sock.userStatusMute('628xxx@s.whatsapp.net', false)
```

### 1.6 Mendengarkan perubahan dari perangkat lain

```js
sock.ev.on('chats.lock',   ({ id, locked }) => console.log('lock', id, locked))
sock.ev.on('chats.update', updates => console.log(updates)) // pin, arsip, mute, dll
```

---

## 2. Method baru: grup, komunitas, akun

```js
// Selisih jam server - lokal (ms). Positif = jam server lebih maju.
const skew = sock.getClockSkewMs()

// Status batas reachout akun (apakah dibatasi mengirim ke kontak baru)
const t = await sock.getReachoutTimelock()
// { isActive, enforcementType, enforcementEndsAt }

// Kuota pesan ke chat baru per siklus
const cap = await sock.getNewChatMessageCapping()            // default 'INDIVIDUAL_NEW_CHAT_THREAD'
// { totalQuota, usedQuota, cycleStartAt, cycleEndAt, serverSentAt, oteStatus, mvStatus, cappingStatus }
console.log(`${cap.usedQuota}/${cap.totalQuota}`)

// Siapa yang boleh membagikan link grup
await sock.groupMemberLinkMode(groupJid, 'admin_link')        // hanya admin
await sock.groupMemberLinkMode(groupJid, 'all_member_link')   // semua member

// Pindahkan kepemilikan komunitas (hanya super admin saat ini)
await sock.communityTransferOwnership(communityJid, '628xxx@s.whatsapp.net')

// Saran subgrup untuk komunitas
const sugg = await sock.communityFetchSubgroupSuggestions(communityJid /*, hintSubgroupJid */)
// [{ jid, subject, description, creator, creationTime, participantCount, isExistingGroup, hiddenGroup }]

// Banding untuk grup yang disuspend (groupJid boleh dengan atau tanpa @g.us)
const r = await sock.groupSubmitSuspensionAppeal(groupJid, { reason: 'Grup komunitas belajar' })
// { success, responseCode, errorMessage, appealCreationTime }

// Apakah grup internal WhatsApp
const internal = await sock.groupIsInternal(groupJid)

// Sudah ada sebelumnya di base ini
await sock.groupMemberShareHistoryMode(groupJid, 'all_member_share') // atau 'admin_share'
await sock.groupMemberAddMode(groupJid, 'all_member_add')            // atau 'admin_add'
```

Semua method MEX (`get*`, `community*`, `groupSubmit*`, `groupIsInternal`) melempar `Boom` bila server menolak.
Gunakan `try/catch` dan baca `err.output?.statusCode` / `err.data`.

```js
try {
  await sock.communityTransferOwnership(communityJid, newOwner)
} catch (err) {
  console.error('gagal:', err.message, err.data)
}
```

---

## 3. Contoh pemakaian di bot (plugin)

```js
// .lock  -> kunci chat ini
export default {
  name: 'lock',
  async execute(sock, ctx, msg) {
    await sock.chatLock(ctx.id, true)
    await ctx.reply('Chat dikunci.')
  }
}
```

```js
// .kuota -> lihat kuota chat baru + status reachout
export default {
  name: 'kuota',
  async execute(sock, ctx) {
    const [cap, lock] = await Promise.all([sock.getNewChatMessageCapping(), sock.getReachoutTimelock()])
    await ctx.reply(`Kuota: ${cap.usedQuota ?? '?'}/${cap.totalQuota ?? '?'}\nReachout dibatasi: ${lock.isActive ? 'ya' : 'tidak'}`)
  }
}
```

---

## 4. Catatan keamanan dan batasan
- `lock` dan `userStatusMute` memakai skema app-state dari zapo-js (versi 7, koleksi `regular_low` dan `regular_high`). Bila WhatsApp mengubah skema, patch bisa ditolak dan memaksa resync.
- Doc-id MEX cocok dengan `protococktail@3.1058448691.0`, tapi WhatsApp bisa mengganti id kapan saja. Perbarui `ZapoMexIds` di `lib/Utils/zapo-extras.js` dari `protococktail/mex` bila perlu.
- Mengirim banyak patch app-state beruntun (mis. mengunci ratusan chat) berisiko dibatasi server. Beri jeda.
