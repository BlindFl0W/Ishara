export type LanguageType = 'CAPTION' | 'SIGN';
export const LanguageType = {
  CAPTION: 'CAPTION' as LanguageType,
  SIGN: 'SIGN' as LanguageType
};

export interface Language {
  code: string;
  name: string;
  type: LanguageType;
}

/**
 * Languages a user can select as their *spoken* language — limited to the codes
 * backed by an ASR model (EN -> Whisper, EGY -> NeMo). Spoken languages reuse the
 * CAPTION-type list, filtered to this allowlist.
 */
export const MODEL_BACKED_SPOKEN_CODES: readonly string[] = ['EN', 'EGY'];
