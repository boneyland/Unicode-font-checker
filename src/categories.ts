/** Unicode general categories in plain words. */
export const CATEGORIES: Record<string, string> = {
  Lu: 'Uppercase letter', Ll: 'Lowercase letter', Lt: 'Titlecase letter', Lm: 'Modifier letter', Lo: 'Other letter',
  Mn: 'Nonspacing mark', Mc: 'Spacing mark', Me: 'Enclosing mark',
  Nd: 'Decimal number', Nl: 'Letter number', No: 'Other number',
  Pc: 'Connector punctuation', Pd: 'Dash punctuation', Ps: 'Opening punctuation', Pe: 'Closing punctuation',
  Pi: 'Initial quote punctuation', Pf: 'Final quote punctuation', Po: 'Other punctuation',
  Sm: 'Math symbol', Sc: 'Currency symbol', Sk: 'Modifier symbol', So: 'Other symbol',
  Zs: 'Space separator', Zl: 'Line separator', Zp: 'Paragraph separator',
  Cc: 'Control', Cf: 'Format', Cs: 'Surrogate', Co: 'Private use', Cn: 'Unassigned',
};
