export type NormalizePairingNumberOptions = {
    /** kode negara untuk nomor berawalan 0 nasional (default '62') */
    defaultCountryCode?: string;
};
export declare const normalizePairingNumber: (input: unknown, options?: NormalizePairingNumberOptions) => string;
