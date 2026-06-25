export type LanguageType = 'CAPTION_SPOKEN' | 'SIGN';

export interface Language {
  code: string;
  name: string;
  type: LanguageType;
}
