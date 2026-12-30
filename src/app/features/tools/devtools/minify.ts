// Only remove whitespace outside SQL literals and comments. Line endings can
// terminate comments or join adjacent string literals in standard SQL.
export function minifySql(input: string): string {
  const tokens =
    input.match(
      /--[^\r\n]*|\/\*[\s\S]*?\*\/|\$([a-zA-Z_][\w]*|)\$[\s\S]*?\$\1\$|'(?:''|\\[\s\S]|[^'\\])*'|"(?:""|[^"])*"|`(?:``|[^`])*`|[ \t\r\n]+|[^]/g,
    ) ?? [];
  let result = '';
  let previous = '';
  let space = '';
  for (const token of tokens) {
    if (/^[ \t\r\n]+$/.test(token)) {
      space = token;
      continue;
    }
    if (previous && space) {
      const newline = /[\r\n]/.test(space);
      if (
        previous.startsWith('--') ||
        (newline && previous.endsWith("'") && token.startsWith("'"))
      ) {
        result += '\n';
      } else if (!previous.endsWith('(') && !',;)'.includes(token[0])) {
        result += ' ';
      }
    }
    result += token;
    previous = token;
    space = '';
  }
  return result;
}

interface Edit {
  start: number;
  end: number;
  text: string;
}

const htmlVerbatim = new Set([
  'pre',
  'textarea',
  'script',
  'style',
  'listing',
  'xmp',
  'plaintext',
  'title',
]);
const markupSpace = /[ \t\r\n\f]+/g;

export async function minifyMarkup(input: string, xmlMode = false): Promise<string> {
  const { Parser } = await import('htmlparser2');
  const edits: Edit[] = [];
  const elements: { preserve: boolean; text: boolean; child: boolean; indentation: Edit[] }[] = [];
  const parser = new Parser(
    {
      onopentag(name, attributes) {
        const parent = elements.at(-1);
        if (parent) parent.child = true;
        const tag = input.slice(parser.startIndex, parser.endIndex + 1);
        const preserve = xmlMode
          ? (attributes['xml:space'] ?? (parent?.preserve ? 'preserve' : 'default')) === 'preserve'
          : !!parent?.preserve || htmlVerbatim.has(name) || Boolean(attributes['style']);
        elements.push({ preserve, text: false, child: false, indentation: [] });
        if (!tag.endsWith('>')) return;
        const compact = tag
          .replace(/"[^"]*"|'[^']*'|[ \t\r\n\f]+/g, (part) =>
            part.startsWith('"') || part.startsWith("'") ? part : part.replace(markupSpace, ' '),
          )
          .replace(/ >$/, '>');
        edits.push({ start: parser.startIndex, end: parser.endIndex + 1, text: compact });
      },
      ontext(value) {
        const element = elements.at(-1);
        if (!element || element.preserve) return;
        if (/[^ \t\r\n]/.test(value)) {
          element.text = true;
          return;
        }
        if (!/[\r\n]/.test(value)) return;
        const edit = {
          start: parser.startIndex,
          end: parser.endIndex + 1,
          text: xmlMode ? '' : ' ',
        };
        if (xmlMode) element.indentation.push(edit);
        else edits.push(edit);
      },
      oncdatastart() {
        const element = elements.at(-1);
        if (element) {
          element.text = true;
          element.preserve = true;
        }
      },
      onclosetag() {
        const element = elements.pop();
        if (xmlMode && element?.child && !element.preserve && !element.text)
          edits.push(...element.indentation);
      },
    },
    { decodeEntities: false, xmlMode },
  );
  parser.end(input);
  let result = '';
  let offset = 0;
  for (const edit of edits.sort((a, b) => a.start - b.start)) {
    result += input.slice(offset, edit.start) + edit.text;
    offset = edit.end;
  }
  return result + input.slice(offset);
}
