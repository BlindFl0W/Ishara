// @ts-ignore
export enum LanguageType {
  SPOKEN = 'SPOKEN',
  SIGN = 'SIGN'
}

export interface Language {
  code: string;
  name: string;
  type: LanguageType;
}
