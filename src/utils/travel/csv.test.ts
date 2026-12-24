import { describe, expect, it } from 'vitest';
import { parseCsv, parseCsvRows, readTable } from './csv';

describe('parseCsv', () => {
  it('reads plain rows and drops a byte order mark', () => {
    expect(parseCsv('﻿a,b\n1,2\n')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });
  it('keeps commas, quotes and line breaks inside quotes', () => {
    expect(parseCsv('x,y\r\n"a,b","say ""hi""\nthere"\r\n')).toEqual([
      ['x', 'y'],
      ['a,b', 'say "hi"\nthere'],
    ]);
  });
  it('keeps empty fields and a last row without a newline', () => {
    expect(parseCsv('a,,c\n,,')).toEqual([
      ['a', '', 'c'],
      ['', '', ''],
    ]);
  });
});

describe('readTable', () => {
  it('maps cells by header, skips blank rows and reports file lines', () => {
    const t = readTable('id,name\n1, 成都 \n\n2,杭州\n');
    expect(t.header).toEqual(['id', 'name']);
    expect(
      t.records.map((r) => [
        r.line,
        r.get('id'),
        r.get('name'),
        r.get('missing'),
      ])
    ).toEqual([
      [2, '1', '成都', ''],
      [4, '2', '杭州', ''],
    ]);
  });
});

describe('line numbers', () => {
  it('counts the lines inside quoted fields, so errors point at the right line', () => {
    const rows = parseCsvRows('a,b\n"one\ntwo",x\r\nlast,y\n');
    expect(rows.map((r) => r.line)).toEqual([1, 2, 4]);
    const t = readTable('id,note\n1,"a\nb"\n2,c\n');
    expect(t.records.map((r) => r.line)).toEqual([2, 4]);
  });
  it('names the line where a quote was left open', () => {
    expect(() => parseCsv('a,b\n1,2\n3,"never closed\n4,5\n')).toThrow(
      '第 3 行开始的引号没有闭合'
    );
  });
});
