import type { measureTypography } from './design-acceptance'

// Independently reviewed catalog expectations, pinned at a0fad453.
// These literals deliberately do not import the application's fallback catalogs.
export const FEEDBACK_LOCALE_CASES = [
  {
    locale: 'ar',
    language: 'ar',
    direction: 'rtl',
    title: 'أفكار للمنتج',
    introduction: 'شارك فكرة، وادعم طلبًا، وتابع ما يعمل عليه الفريق.',
    about: 'حول Venturi',
  },
  {
    locale: 'de',
    language: 'de',
    direction: 'ltr',
    title: 'Produktideen',
    introduction:
      'Teile eine Idee, unterstütze einen Vorschlag und verfolge, woran das Team arbeitet.',
    about: 'Über Venturi',
  },
  {
    locale: 'en',
    language: 'en',
    direction: 'ltr',
    title: 'Product ideas',
    introduction: 'Share an idea, support a request, and follow what the team is working on.',
    about: 'About Venturi',
  },
  {
    locale: 'es',
    language: 'es',
    direction: 'ltr',
    title: 'Ideas para el producto',
    introduction:
      'Comparte una idea, apoya una solicitud y sigue en qué está trabajando el equipo.',
    about: 'Acerca de Venturi',
  },
  {
    locale: 'fr',
    language: 'fr',
    direction: 'ltr',
    title: 'Idées pour le produit',
    introduction: 'Partagez une idée, soutenez une demande et suivez le travail de l’équipe.',
    about: 'À propos de Venturi',
  },
  {
    locale: 'pt-BR',
    language: 'pt-BR',
    direction: 'ltr',
    title: 'Ideias para o produto',
    introduction: 'Compartilhe uma ideia, apoie uma solicitação e acompanhe o trabalho da equipe.',
    about: 'Sobre Venturi',
  },
  {
    locale: 'ru',
    language: 'ru',
    direction: 'ltr',
    title: 'Идеи для продукта',
    introduction:
      'Поделитесь идеей, поддержите предложение и следите за тем, над чем работает команда.',
    about: 'О Venturi',
  },
  {
    locale: 'zh-CN',
    language: 'zh-CN',
    direction: 'ltr',
    title: '产品创意',
    introduction: '分享想法、支持需求，并关注团队正在开展的工作。',
    about: '关于 Venturi',
  },
  {
    locale: 'zh-TW',
    language: 'zh-TW',
    direction: 'ltr',
    title: '產品創意',
    introduction: '分享想法、支持需求，並關注團隊正在進行的工作。',
    about: '關於 Venturi',
  },
] as const

type Finding = Awaited<ReturnType<typeof measureTypography>>['findings'][number]
type PunctuationInput = Pick<
  Finding,
  'elementOrRegion' | 'renderedText' | 'direction' | 'writingMode' | 'lines'
>

/**
 * Preserve terminal punctuation's logical offset and physical placement for review.
 * A direction attribute does not identify the direction of an embedded text run.
 * This observer never approves punctuation, shaping or mixed-direction composition.
 */
export function observeTerminalPunctuation(findings: PunctuationInput[]) {
  return {
    schema: 'venturi.terminal-punctuation-evidence.v1',
    status: 'review-required' as const,
    findings: findings.map((finding) => {
      const text = finding.renderedText.trimEnd()
      const terminal = Array.from(text).at(-1) ?? ''
      const start = text.length - terminal.length
      const fragments = finding.lines.flatMap((line) =>
        line.fragments.map((fragment) => ({ ...fragment, lineIndex: line.index }))
      )
      const matches = /[.!?。！？؟]/u.test(terminal)
        ? fragments.filter((fragment) => fragment.start === start && fragment.end === text.length)
        : []
      const before = fragments.filter((fragment) => fragment.end <= start)
      const previousEnd = Math.max(-1, ...before.map((fragment) => fragment.end))
      const previous =
        text.slice(previousEnd, start).trim().length === 0
          ? before.filter((fragment) => fragment.end === previousEnd)
          : []
      const mark = matches.length === 1 ? matches[0] : null
      const preceding = previous.length === 1 ? previous[0] : null
      const measurable = (fragment: NonNullable<typeof mark>) =>
        [
          fragment.rect.left,
          fragment.rect.right,
          fragment.rect.top,
          fragment.rect.bottom,
          fragment.rect.width,
          fragment.rect.height,
        ].every(Number.isFinite) &&
        fragment.rect.width > 0 &&
        fragment.rect.height > 0
      let relation:
        | 'left-of-preceding-grapheme'
        | 'right-of-preceding-grapheme'
        | 'overlaps-preceding-grapheme'
        | 'different-physical-line'
        | 'unresolved' = 'unresolved'
      if (mark && preceding && measurable(mark) && measurable(preceding)) {
        relation =
          mark.lineIndex !== preceding.lineIndex
            ? 'different-physical-line'
            : mark.rect.right <= preceding.rect.left
              ? 'left-of-preceding-grapheme'
              : mark.rect.left >= preceding.rect.right
                ? 'right-of-preceding-grapheme'
                : 'overlaps-preceding-grapheme'
      }
      return {
        elementOrRegion: finding.elementOrRegion,
        direction: finding.direction,
        writingMode: finding.writingMode,
        terminal,
        logicalStart: start,
        terminalFragments: matches,
        precedingFragments: previous,
        relation,
        status: 'review-required' as const,
        reason:
          matches.length !== 1 || previous.length !== 1
            ? 'Missing or ambiguous fragments require rendered review.'
            : 'Physical placement is observed; text-run direction and punctuation correctness require rendered review.',
      }
    }),
  }
}
