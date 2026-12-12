# @kelvdra/baileys di atas Baileys 7.2.0 (WhiskeySockets)

Basis: Baileys 7.2.0 resmi (`baileys-core` + `protococktail`). Semua fitur kelvdra di-port ke atasnya.

## Yang dibawa dari kelvdra
Hydra handler (`sock.kelvdra`), MessageBuilder/AIRich/Carousel, VoIP, Store, auth state Mongo/MySQL/Postgres/Redis/NekoDB,
newsletter API lengkap, humanizer, jid-resolver, custom presence, mmg/imageHd, upload cache, setThemeGroup,
sendHTML/sendAlbumMessage/sendAIRich/sendStatusMentions, sticker pack, payment/split payment, native-flow,
music annotation, richLink, externalAdReply, getAdminStatus, checkAccountHealth, normalisasi pairing code (`pairingCountryCode`).

## Yang mengikuti Baileys 7.2.0
Core socket, noise, signal, app-state, LockManager, auto-connect/reconnect native (`sock.status`),
group history, message addon/secret, tipe `interactive`/`replyButtons`/`template`/`list` resmi.
Wrapper `makeAutoReconnectSocket` tidak disertakan karena 7.2.0 sudah punya reconnect native.

## Perubahan dependency
`whatsapp-rust-bridge`, `protobufjs`, `@kelvdra/libsignal` diganti `protococktail`, `baileys-core`, `libsignal ^7.0.1`.

## Batasan (belum teruji runtime)
Dicek statis saja: syntax, graf import/export, identifier tak terdefinisi, import penuh dengan stub.
Belum dijalankan ke WhatsApp asli. Kompatibilitas tipe proto kelvdra (AIRich, stickerPack, carousel) dengan protococktail belum terverifikasi.
Typing method kelvdra ada di `Socket/kelvdra-extras.d.ts` (sebagian longgar `any`).
