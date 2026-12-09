/** Utilitários de CPF usados no formulário de cobrança da assinatura. */

/** Remove tudo que não for dígito. */
export const onlyDigits = (value: string | null | undefined): string => (value ?? '').replace(/\D/g, '');

/** Aplica a máscara 000.000.000-00, tolerando digitação parcial. */
export const formatCpf = (value: string | null | undefined): string => {
  const digits = onlyDigits(value).slice(0, 11);

  return digits
    .replace(/^(\d{3})(\d)/, '$1.$2')
    .replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/^(\d{3})\.(\d{3})\.(\d{3})(\d)/, '$1.$2.$3-$4');
};

/** Confere quantidade de dígitos e os dois dígitos verificadores. */
export const isValidCpf = (value: string | null | undefined): boolean => {
  const digits = onlyDigits(value);
  if (digits.length !== 11 || /^(\d)\1{10}$/.test(digits)) return false;

  const checkDigit = (length: number): number => {
    let sum = 0;
    for (let index = 0; index < length; index += 1) {
      sum += Number(digits[index]) * (length + 1 - index);
    }
    const rest = (sum * 10) % 11;
    return rest === 10 ? 0 : rest;
  };

  return checkDigit(9) === Number(digits[9]) && checkDigit(10) === Number(digits[10]);
};
