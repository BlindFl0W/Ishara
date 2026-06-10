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
