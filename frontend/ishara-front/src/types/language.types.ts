export type LanguageType = 'SPOKEN' | 'SIGN';
export const LanguageType = {
  SPOKEN: 'SPOKEN' as LanguageType,
  SIGN: 'SIGN' as LanguageType
};

export interface Language {
  code: string;
  name: string;
  type: LanguageType;
}
