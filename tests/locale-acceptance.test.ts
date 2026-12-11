import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  FEEDBACK_LOCALE_CASES,
  observeTerminalPunctuation,
} from '../apps/web/e2e/utils/locale-acceptance'
import { SUPPORTED_LOCALES } from '../apps/web/src/lib/shared/i18n'

type Finding = Parameters<typeof observeTerminalPunctuation>[0][number]
type Fragment = Finding['lines'][number]['fragments'][number]

function fragment(text: string, start: number, left: number): Fragment {
  return {
    text,
    start,
    end: start + text.length,
    nodePath: 'p:nth-child(1)::text(0)',
    rect: { x: left, y: 0, left, right: left + 4, top: 0, bottom: 12, width: 4, height: 12 },
  }
}

function finding(text: string, terminalLeft: number, precedingLeft = 10): Finding {
  const terminal = Array.from(text).at(-1)!
  const start = text.length - terminal.length
  return {
    elementOrRegion: 'p:nth-child(1)',
    renderedText: text,
    direction: 'rtl',
    writingMode: 'horizontal-tb',
    lines: [
      {
        index: 0,
        top: 0,
        bottom: 12,
        left: 0,
        right: 100,
        span: 100,
        text,
        wordCount: null,
        fragments: [
          fragment(text.slice(start - 1, start), start - 1, precedingLeft),
          fragment(terminal, start, terminalLeft),
        ],
      },
    ],
  }
}

describe('REQ-03 / REQ-07 / REQ-15 nine-locale acceptance prerequisites', () => {
  it('covers every supported catalog exactly once with independent exact strings', () => {
    const locales = FEEDBACK_LOCALE_CASES.map((item) => item.locale.toLowerCase())
    expect([...locales].sort()).toEqual([...SUPPORTED_LOCALES].sort())
    expect(new Set(locales).size).toBe(locales.length)
    for (const item of FEEDBACK_LOCALE_CASES) {
      const catalog = JSON.parse(
        readFileSync(
          new URL(
            '../apps/web/src/locales/' + item.locale.toLowerCase() + '.json',
            import.meta.url
          ),
          'utf8'
        )
      ) as Record<string, string>
      expect(catalog['portal.feedback.pageTitle']).toBe(item.title)
      expect(catalog['portal.feedback.introduction']).toBe(item.introduction)
      expect(catalog['portal.feedback.sidebar.aboutVenturi']?.replace('{brand}', 'Venturi')).toBe(
        item.about
      )
    }
  })
})

describe('terminal punctuation observations do not approve bidi composition', () => {
  it('records a trailing Arabic period on the left without calling it a failure or pass', () => {
    const result = observeTerminalPunctuation([finding('الفريق.', 2)])
    expect(result.status).toBe('review-required')
    expect(result.findings[0].relation).toBe('left-of-preceding-grapheme')
    expect(result.findings[0].status).toBe('review-required')
  })

  it('retains the leading-edge English period under an RTL paragraph for review', () => {
    const result = observeTerminalPunctuation([finding('Team.', 2, 60)])
    expect(result.findings[0].terminal).toBe('.')
    expect(result.findings[0].logicalStart).toBe(4)
    expect(result.findings[0].relation).toBe('left-of-preceding-grapheme')
    expect(result.findings[0].status).toBe('review-required')
  })

  it('records right-side CJK punctuation without approving its glyph or shaping', () => {
    const result = observeTerminalPunctuation([finding('工作。', 20)])
    expect(result.findings[0].relation).toBe('right-of-preceding-grapheme')
    expect(result.findings[0].status).toBe('review-required')
  })

  it('preserves UTF-16 offsets and trailing whitespace', () => {
    const item = finding('😀A.', 20)
    item.renderedText += '  '
    const result = observeTerminalPunctuation([item])
    expect(result.findings[0].logicalStart).toBe(3)
    expect(result.findings[0].terminalFragments[0].end).toBe(4)
  })

  it('does not choose one of duplicate terminal glyph rectangles', () => {
    const item = finding('Team.', 20)
    item.lines[0].fragments.push({ ...item.lines[0].fragments[1] })
    const result = observeTerminalPunctuation([item])
    expect(result.findings[0].terminalFragments).toHaveLength(2)
    expect(result.findings[0].relation).toBe('unresolved')
  })

  it('keeps missing glyph evidence unresolved', () => {
    const item = finding('Team.', 20)
    item.lines[0].fragments.pop()
    expect(observeTerminalPunctuation([item]).findings[0].relation).toBe('unresolved')
  })

  it('does not infer placement from non-finite geometry', () => {
    const item = finding('Team.', 20)
    item.lines[0].fragments[1].rect.left = Number.NaN
    expect(observeTerminalPunctuation([item]).findings[0].relation).toBe('unresolved')
  })

  it('does not jump over an unmeasured non-whitespace grapheme', () => {
    const item = finding('Team.', 20)
    item.lines[0].fragments[0] = fragment('a', 2, 10)
    const result = observeTerminalPunctuation([item])
    expect(result.findings[0].precedingFragments).toEqual([])
    expect(result.findings[0].relation).toBe('unresolved')
  })

  it.each(['width', 'height'] as const)(
    'rejects an infinite %s despite finite edges',
    (dimension) => {
      const item = finding('Team.', 20)
      item.lines[0].fragments[1].rect[dimension] = Number.POSITIVE_INFINITY
      expect(observeTerminalPunctuation([item]).findings[0].relation).toBe('unresolved')
    }
  )

  it('distinguishes a punctuation-only wrapped line from same-line placement', () => {
    const item = finding('Team.', 20)
    const terminal = item.lines[0].fragments.pop()!
    item.lines.push({ ...item.lines[0], index: 1, fragments: [terminal] })
    expect(observeTerminalPunctuation([item]).findings[0].relation).toBe('different-physical-line')
  })
})
