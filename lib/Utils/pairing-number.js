import { PHONENUMBER_MCC } from '../Defaults/index.js';
/** Kode negara yang dikenal (dari phonenumber-mcc.json; "1-684" -> "1"). */
const COUNTRY_CODES = new Set(Object.keys(PHONENUMBER_MCC).map(key => key.split('-')[0]));
/** Negara yang nomor internasionalnya tetap memakai 0 di depan nomor lokal (mis. Italia +39 06...). */
const KEEPS_LEADING_ZERO = new Set(['39', '378', '379']);
const findCountryCode = (digits) => {
    for (const length of [3, 2, 1]) {
        const candidate = digits.slice(0, length);
        if (candidate.length === length && COUNTRY_CODES.has(candidate)) {
            return candidate;
        }
    }
    return undefined;
};
/**
 * Normalisasi nomor untuk pairing code. Hasilnya hanya digit, format internasional tanpa "+".
 *
 * - `+62 812-3456`, `62812...`      -> tidak berubah (sudah internasional)
 * - `0812...` (awalan 0 nasional)   -> `defaultCountryCode` + `812...` (default '62', jadi 08 -> 628)
 * - `0044 7911...` / `00 60 12...`  -> awalan internasional 00 dibuang
 * - `620812...`, `4407911...`       -> 0 nyasar setelah kode negara dibuang (kecuali Italia dll.)
 * - nomor tanpa 0 dan tanpa kode negara yang dikenal dibiarkan apa adanya
 *
 * @param input nomor dalam format apa pun
 * @param options.defaultCountryCode kode negara untuk nomor berawalan 0 (default '62')
 */
export const normalizePairingNumber = (input, options = {}) => {
    const defaultCountryCode = String(options.defaultCountryCode ?? '62').replace(/\D/g, '') || '62';
    let num = String(input ?? '').replace(/\D/g, '');
    if (!num) {
        return '';
    }
    if (num.startsWith('00')) {
        // awalan panggilan internasional: sisanya sudah memuat kode negara
        num = num.replace(/^0+/, '');
    }
    else if (num.startsWith('0')) {
        // awalan trunk nasional: ganti dengan kode negara default
        return defaultCountryCode + num.replace(/^0+/, '');
    }
    const countryCode = findCountryCode(num);
    if (countryCode && !KEEPS_LEADING_ZERO.has(countryCode) && num.startsWith(countryCode + '0')) {
        num = countryCode + num.slice(countryCode.length).replace(/^0+/, '');
    }
    return num;
};
