// KaTeX is imported from its ES build by file, so its chemistry extension (\ce{…}, which registers itself on import)
// always extends the same KaTeX, in the browser and in tests alike.
declare module 'katex/dist/katex.mjs' {
  import katex from 'katex';
  export default katex;
}
declare module 'katex/dist/contrib/mhchem.mjs';
