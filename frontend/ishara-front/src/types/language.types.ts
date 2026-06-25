export type LanguageType = 'CAPTION_SPOKEN' | 'SIGN' | 'TRANSLATION';

export interface Language {
  code: string;
  name: string;
  type: LanguageType;
}
