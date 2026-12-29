import { describe, expect, it } from 'vitest'
import { csvCell } from './csv'

describe('csvCell', () => {
  it('quotes text and escapes quotes', () => {
    expect(csvCell('a "b", c')).toBe('"a ""b"", c"')
  })
  it('stops a formula from running in a spreadsheet', () => {
    expect(csvCell('=HYPERLINK("x")')).toBe('"\'=HYPERLINK(""x"")"')
  })
  it('leaves negative numbers alone', () => {
    expect(csvCell(-5)).toBe('"-5"')
  })
})
