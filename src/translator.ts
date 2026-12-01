import KeylessYoudao, { WebTranslation } from './keyless-youdao';
import Workflow, { Result } from './workflow/workflow';
import { entryDetail } from './entry-detail';

export class YoudaoResponseError extends Error {
  constructor(public code: number) {
    super(`Youdao website could not translate this lookup (code ${code})`);
  }
}

export function normalizeInput(query: string): string {
  return query.trim();
}

function direction(response: WebTranslation): { source: string; target: string } | undefined {
  const pair = response.type?.split('2');
  return pair?.length === 2 ? { source: pair[0], target: pair[1] } : undefined;
}

function sameLanguage(a: string, b: string): boolean {
  return a.toLocaleLowerCase() === b.toLocaleLowerCase();
}

function sourceIsNative(source: string, native: string, learning: string): boolean {
  if (sameLanguage(source, native)) return true;
  if (sameLanguage(source, learning)) return false;
  return (
    source.toLocaleLowerCase().startsWith('zh-') &&
    native.toLocaleLowerCase().startsWith('zh-') &&
    !learning.toLocaleLowerCase().startsWith('zh-')
  );
}

export function lookupResults(
  data: WebTranslation,
  query: string,
  dictionaryOnly = false,
): Result[] {
  if (data.code !== 0) throw new YoudaoResponseError(data.code);
  const translation = (data.translateResult || [])
    .flat()
    .map((item) => item.tgt || '')
    .join('')
    .trim();
  if (!translation && !dictionaryOnly) throw new Error('Youdao website returned no translation');
  const url = `https://www.youdao.com/w/${encodeURIComponent(query)}`;
  const results: Result[] = [];
  const seen = new Set<string>();
  const englishWord = data.dictResult?.ec?.word;
  const chineseWord = data.dictResult?.ce?.word;
  const headword = englishWord?.['return-phrase'] || chineseWord?.['return-phrase'];
  const exactHeadword =
    !headword || String(headword).toLocaleLowerCase() === query.toLocaleLowerCase();
  const phones = exactHeadword
    ? [
        englishWord?.ukphone && `UK /${String(englishWord.ukphone).trim()}/`,
        englishWord?.usphone && `US /${String(englishWord.usphone).trim()}/`,
        chineseWord?.phone && `Pinyin ${String(chineseWord.phone).trim()}`,
      ]
        .filter(Boolean)
        .join(' · ')
    : '';
  const add = (title: string, subtitle: string, partOfSpeech?: string) => {
    const clean = title.trim();
    const key = `${String(partOfSpeech || '').toLocaleLowerCase()}\0${clean.toLocaleLowerCase()}`;
    if (!clean || seen.has(key)) return;
    seen.add(key);
    results.push({
      title: clean,
      subtitle,
      arg: clean,
      pronounce: query,
      quicklookurl: url,
      partOfSpeech,
      phonetics: phones || undefined,
    });
  };
  if (!dictionaryOnly) add(translation, query);
  const detail = entryDetail(data, query, translation);
  if (detail)
    results.push({
      title: `Show full entry for ${query}`,
      subtitle: 'All available meanings and word details',
      arg: detail,
      pronounce: query,
      detail: true,
    });

  for (const entry of data.dictResult?.ec?.word?.trs || []) {
    for (const meaning of String(entry.tran || '').split(/[；;]\s*/)) {
      add(meaning, `${entry.pos || 'Meaning'} · ${query}`, entry.pos);
    }
  }
  for (const entry of data.dictResult?.ce?.word?.trs || []) {
    add(
      String(entry['#text'] || ''),
      `${query} · ${entry['#tran'] || 'Dictionary meaning'}`,
      entry.pos || entry['#pos'],
    );
  }
  return results;
}

type Lookup = (word: string, from: string, to: string) => Promise<WebTranslation>;
export default class Translator {
  private lookup: Lookup;

  constructor(
    private nativeLanguage: string = 'zh-CHS',
    private learningLanguage: string = 'en',
    sessionPath = '',
    lookup?: Lookup,
  ) {
    const provider = new KeylessYoudao(sessionPath);
    this.lookup = lookup || provider.lookup.bind(provider);
  }

  async translate(
    query: string,
    dictionaryOnly = false,
    explicitDirection?: { from: string; to: string },
  ): Promise<string> {
    const word = normalizeInput(query);
    if (explicitDirection) {
      const response = await this.lookup(word, explicitDirection.from, explicitDirection.to);
      return new Workflow().compose(lookupResults(response, word, dictionaryOnly), word).output();
    }
    const detected = await this.lookup(word, 'auto', this.nativeLanguage);
    if (detected.code === 50) throw new YoudaoResponseError(50);
    const pair = detected.code === 0 ? direction(detected) : undefined;
    const source = pair?.source || this.learningLanguage;
    const target = sourceIsNative(source, this.nativeLanguage, this.learningLanguage)
      ? this.learningLanguage
      : this.nativeLanguage;
    let response =
      pair && sameLanguage(pair.target, target)
        ? detected
        : await this.lookup(word, source, target);
    const translated = (response.translateResult || [])
      .flat()
      .map((item) => item.tgt || '')
      .join('')
      .trim();
    if (response === detected && sameLanguage(translated, word)) {
      const explicit = await this.lookup(word, source, target);
      if (explicit.code === 0) response = explicit;
    }
    return new Workflow().compose(lookupResults(response, word, dictionaryOnly), word).output();
  }
}
