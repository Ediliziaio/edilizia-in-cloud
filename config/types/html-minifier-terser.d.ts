declare module "html-minifier-terser" {
  export interface Options {
    collapseWhitespace?: boolean;
    collapseInlineTagWhitespace?: boolean;
    removeComments?: boolean;
    ignoreCustomComments?: RegExp[];
    minifyCSS?: boolean;
    minifyJS?: boolean;
    removeAttributeQuotes?: boolean;
    removeRedundantAttributes?: boolean;
    removeScriptTypeAttributes?: boolean;
    removeStyleLinkTypeAttributes?: boolean;
    sortAttributes?: boolean;
    sortClassName?: boolean;
    useShortDoctype?: boolean;
    preserveLineBreaks?: boolean;
  }
  export function minify(html: string, options?: Options): Promise<string>;
}
