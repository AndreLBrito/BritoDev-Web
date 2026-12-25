import { validateBr } from 'js-brasil';
export function validateRegistration(value: string, state: string) {
  return validateBr['inscricaoestadual'](value, state) === true;
}
