/**
 * Clave temporal al azar para el "Restablecer clave" del admin.
 *
 * El backend, si no se le manda `password`, pone siempre "123456": cualquiera
 * que conozca ese valor podría entrar a una cuenta recién restablecida antes
 * que su dueño. Por eso el front genera una distinta cada vez (el usuario
 * igual queda con `mustChangePassword` y la cambia al ingresar).
 *
 * Sin caracteres que se confunden al dictarla o leerla (0/O, 1/l/I).
 */
const ALPHABET = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateTempPassword(length = 8): string {
  const out: string[] = [];
  // Descarta los bytes que meterían sesgo al hacer módulo.
  const limit = 256 - (256 % ALPHABET.length);
  while (out.length < length) {
    const bytes = crypto.getRandomValues(new Uint8Array(length * 2));
    for (const b of bytes) {
      if (b < limit && out.length < length) out.push(ALPHABET[b % ALPHABET.length]);
    }
  }
  return out.join('');
}
