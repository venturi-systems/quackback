/**
 * REQ-FEEDBACK-ENTRY: this acceptance has no dependency on the serial login
 * journeys. Keep it in its own file so a tolerated login failure cannot skip
 * the responsive typography, provider controls, and actual zoom checks.
 */
import { test, expect } from '@playwright/test'
import { assertDesignFixtureEnvironment } from '../../utils/design-fixture-guard'
import { measureTypography, measureReflow } from '../../utils/design-acceptance'
import { measureFocusIndicator } from '../../utils/forced-colors-focus'
import { measureRenderedFonts } from '../../utils/rendered-font-evidence'
import { withDesignBrowserZoom } from '../../utils/browser-zoom-actuator'
import {
  flushMagicLinkRateLimit,
  setPortalAuthMethods,
  setEntrySocialProviders,
  setPortalVisibility,
} from '../../utils/access-helpers'

test.beforeAll(() => {
  flushMagicLinkRateLimit()
  setPortalVisibility('public')
  setPortalAuthMethods('restore')
})

test.beforeEach(async ({ page }) => {
  await page.context().clearCookies()
  await page.addInitScript(() => {
    localStorage.clear()
    sessionStorage.clear()
  })
})

/** REQ-FEEDBACK-ENTRY: responsive public entry, with the existing auth path intact. */
test('(3a) public entry preserves readable type, provider controls and reflow', async ({
  page,
  baseURL,
}, testInfo) => {
  test.setTimeout(120_000)
  await assertDesignFixtureEnvironment(baseURL)
  setPortalVisibility('authenticated')
  try {
    await page.goto('/')
    await page.waitForLoadState('networkidle')
    await expect(
      page.getByRole('heading', { level: 1, name: 'Share feedback with Acme Corp' })
    ).toBeVisible()
    const help = page.locator('details[data-public-sign-in-help]')
    // The ready sign-in has no help dropdown; the full compact footer remains present.
    await expect(help).toBeHidden()
    await expect(page.getByText('Who can do what', { exact: true })).toHaveCount(0)
    await expect(page.getByRole('link', { name: 'Software notices' })).toHaveCount(1)
    const entrySource = await page
      .getByRole('link', { name: 'Source code', exact: true })
      .getAttribute('href')
    expect(entrySource).toMatch(
      /^https:\/\/github\.com\/venturi-systems\/quackback\/tree\/[0-9a-f]{7,40}$/
    )
    expect(process.env.GITHUB_SHA!.startsWith(entrySource!.split('/').at(-1)!)).toBe(true)
    await expect(
      page.locator('a[href*="/investor/demo"], a[href$="/demo"], a[href$="/demo/"]')
    ).toHaveCount(0)
    await expect(page.getByRole('link', { name: /product demo/i })).toHaveCount(0)
    await expect(page.getByRole('navigation', { name: 'Legal and sitemap' })).toHaveCount(1)
    const initialViewports = []
    try {
      for (const [width, height] of [
        [1440, 900],
        [1366, 768],
        [1280, 720],
        [768, 1024],
        [390, 844],
        [375, 667],
      ]) {
        await page.setViewportSize({ width, height })
        await page.evaluate(() => document.fonts.ready.then(() => undefined))
        const initial = await page.evaluate(() => {
          const root = document.documentElement
          const layout = document.querySelector('.portal-gate__layout')!.getBoundingClientRect()
          const footer = document.querySelector('.venturi-footer')!.getBoundingClientRect()
          return {
            width: innerWidth,
            height: innerHeight,
            documentWidth: root.scrollWidth,
            documentHeight: root.scrollHeight,
            clientWidth: root.clientWidth,
            layoutTop: layout.top,
            layoutBottom: layout.bottom,
            footerHeight: footer.height,
            footerBottom: footer.bottom,
            footerTop: footer.top,
            footerNavWidth: document
              .querySelector('.venturi-footer__legal')!
              .getBoundingClientRect().width,
            footerLinks: Array.from(document.querySelectorAll('.venturi-footer a')).map((link) => {
              const style = getComputedStyle(link)
              return {
                text: link.textContent,
                box: link.getBoundingClientRect().toJSON(),
                fontSize: style.fontSize,
                fontWeight: style.fontWeight,
                letterSpacing: style.letterSpacing,
                fontOpticalSizing: style.fontOpticalSizing,
                fontVariationSettings: style.fontVariationSettings,
              }
            }),
            overflow: getComputedStyle(root).overflowY,
          }
        })
        // Preserve evidence for the failing viewport before assertions run.
        const footerFonts = await measureRenderedFonts(
          page,
          Array.from(
            { length: 5 },
            (_, index) => '.venturi-footer__legal li:nth-child(' + (index + 2) + ') a'
          )
        )
        initialViewports.push({
          ...initial,
          browserVersion: page.context().browser()?.version(),
          footerFonts,
        })
        expect(initial.documentWidth).toBeLessThanOrEqual(width)
        expect(initial.layoutTop).toBeGreaterThanOrEqual(0)
        // Natural vertical scrolling preserves readable text on short screens.
        // The footer ends the document, without an empty band after it.
        expect(Math.abs(initial.footerBottom - initial.documentHeight)).toBeLessThanOrEqual(1)
        expect(initial.footerTop).toBeGreaterThanOrEqual(initial.layoutBottom)
        const footerGap = initial.footerTop - initial.layoutBottom
        // A short page can use the remaining viewport height to pin its footer.
        // Once content needs scrolling, only the designed bottom padding remains.
        expect(footerGap).toBeLessThanOrEqual(
          Math.max(72, height - initial.layoutBottom - initial.footerHeight) + 1
        )
        expect(initial.layoutTop).toBeLessThanOrEqual(160)
        expect(initial.overflow).not.toMatch(/hidden|clip/)
      }
    } finally {
      await testInfo.attach('entry-initial-viewport', {
        body: Buffer.from(JSON.stringify(initialViewports)),
        contentType: 'application/json',
      })
    }
    const firstControl = page
      .locator(
        '.portal-gate__form fieldset button:enabled, .portal-gate__form fieldset input:enabled'
      )
      .first()
    await firstControl.focus()
    const focus = await measureFocusIndicator(firstControl)
    expect(
      focus.focused && focus.focusVisible && focus.visible && focus.unclipped && focus.unobscured
    ).toBe(true)
    await testInfo.attach('entry-control-focus', {
      body: Buffer.from(JSON.stringify(focus)),
      contentType: 'application/json',
    })
    const records = []
    for (const width of [
      320, 390, 639, 640, 641, 767, 768, 769, 1023, 1024, 1025, 1440, 1920, 2560,
    ]) {
      await page.setViewportSize({ width, height: 1000 })
      await expect(help).toBeHidden()
      await page.evaluate(() => document.fonts.ready.then(() => undefined))
      const geometry = await page.evaluate(() => {
        const intro = document.querySelector('.portal-gate__layout > .portal-gate__intro')!
        const form = document.querySelector('.portal-gate__signin')!
        return {
          viewport: innerWidth,
          clientWidth: document.documentElement.clientWidth,
          document: document.documentElement.scrollWidth,
          intro: intro.getBoundingClientRect().toJSON(),
          form: form.getBoundingClientRect().toJSON(),
          text: Array.from(
            document.querySelectorAll(
              '.portal-gate__layout h1, .portal-gate__lead, .portal-gate__access'
            )
          ).map((element) => ({
            text: element.textContent,
            size: parseFloat(getComputedStyle(element).fontSize),
            heading: /^H[1-6]$/.test(element.tagName),
          })),
        }
      })
      expect(geometry.document).toBeLessThanOrEqual(width)
      for (const item of geometry.text)
        expect(item.size, item.text ?? '').toBeGreaterThanOrEqual(item.heading ? 18 : 16)
      // Owner direction (2026-10-07): the social sign-in is centered. At every
      // width the sign-in section sits below the introduction, and both share
      // the page's center line.
      const centerOf = (box: { x: number; width: number }) => box.x + box.width / 2
      expect(geometry.form.y).toBeGreaterThanOrEqual(geometry.intro.bottom)
      expect(Math.abs(centerOf(geometry.form) - geometry.clientWidth / 2)).toBeLessThanOrEqual(1)
      expect(Math.abs(centerOf(geometry.intro) - geometry.clientWidth / 2)).toBeLessThanOrEqual(1)
      expect(geometry.form.width).toBeLessThanOrEqual(416)
      const typography = await measureTypography(
        page,
        [
          {
            selector: '.portal-gate__title',
            profile: 'headline',
            origin: 'authored',
            locale: 'en-US',
          },
          {
            selector: '.portal-gate__access',
            profile: 'short-copy',
            origin: 'authored',
            locale: 'en-US',
          },
        ],
        { artifactRevision: process.env.GITHUB_SHA!, state: `entry-${width}` }
      )
      expect(typography.coverage.every((item) => item.status === 'measured')).toBe(true)
      expect(
        typography.findings.filter((item) =>
          ['fail', 'review-required'].includes(item.linePolicyStatus)
        )
      ).toEqual([])
      const fonts = await measureRenderedFonts(
        page,
        typography.findings.map((item) => item.elementOrRegion)
      )
      expect(fonts.status).toBe('pass')
      records.push({ width, geometry, typography, fonts })
      if ([390, 1440, 2560].includes(width)) {
        await testInfo.attach(`entry-${width}`, {
          body: await page.screenshot({ fullPage: true }),
          contentType: 'image/png',
        })
      }
      await expect(help).toBeHidden()
      const compact = await page.evaluate(() => {
        const form = document.querySelector('.portal-gate__form')!.getBoundingClientRect()
        return {
          formWidth: form.width,
          targets: Array.from(document.querySelectorAll('.venturi-footer a')).map((element) => {
            const rect = element.getBoundingClientRect()
            return { text: element.textContent, width: rect.width, height: rect.height }
          }),
        }
      })
      expect(compact.formWidth).toBeLessThanOrEqual(416)
      expect(compact.targets).toHaveLength(19)
      for (const target of compact.targets) {
        expect(target.width, target.text ?? '').toBeGreaterThanOrEqual(44)
        expect(target.height, target.text ?? '').toBeGreaterThanOrEqual(44)
      }
      await expect(page.getByRole('link', { name: 'Software notices' })).toHaveCount(1)
      await expect(page.getByRole('link', { name: 'Software notices', exact: true })).toBeVisible()
      if ([390, 1440, 2560].includes(width)) {
        await testInfo.attach(`entry-folded-${width}`, {
          body: await page.screenshot({ fullPage: true }),
          contentType: 'image/png',
        })
      }
    }
    await testInfo.attach('entry-layout-evidence', {
      body: Buffer.from(JSON.stringify(records)),
      contentType: 'application/json',
    })

    for (const factor of [2, 4] as const) {
      await withDesignBrowserZoom(
        { baseURL, viewport: { width: 1280, height: 1000 } },
        async ({ page: zoomPage, setZoom }) => {
          await zoomPage.goto('/')
          await expect(zoomPage.locator('.portal-gate__layout')).toBeVisible()
          const zoom = await setZoom(factor)
          await expect(zoomPage.locator('[data-public-sign-in-ready]')).toHaveAttribute(
            'data-public-sign-in-ready',
            'true'
          )
          await expect(zoomPage.locator('details[data-public-sign-in-help]')).toBeHidden()
          await zoomPage.addStyleTag({
            content: `
            .portal-gate--entry * { line-height: 1.5 !important; letter-spacing: .12em !important; word-spacing: .16em !important; }
            .portal-gate--entry p { margin-block-end: 2em !important; }
          `,
          })
          const reflow = await measureReflow(
            zoomPage,
            [
              { selector: '.portal-gate__layout', expectInteractive: true },
              { selector: '.venturi-footer', expectInteractive: true },
            ],
            {
              artifactRevision: process.env.GITHUB_SHA!,
              state: `entry-zoom-${factor}`,
              stress: 'actual browser zoom and text spacing',
            }
          )
          expect(reflow.issues).toEqual([])
          await expect(
            zoomPage.getByRole('heading', { level: 1, name: 'Share feedback with Acme Corp' })
          ).toBeVisible()
          await expect(zoomPage.getByLabel(/email/i)).toBeVisible()
          await testInfo.attach(`entry-zoom-${factor}`, {
            body: Buffer.from(JSON.stringify({ zoom, reflow })),
            contentType: 'application/json',
          })
        }
      )
    }
    // Feedback #511 (November 13) supersedes the phone-height-only compact
    // footer: four groups and single-column legal links may scroll naturally.
    // Keep the form in the first viewport, desktop fit, every link and target,
    // and the earlier email, keyboard, zoom and spacing coverage.
    const fittedViewports = []
    try {
      setPortalVisibility('private')
      setPortalAuthMethods('enable-social-only-temporarily')
      setEntrySocialProviders('seed')
      await page.goto('/')
      await expect(page.getByTestId('portal-gate-access')).toContainText(
        'Access is approved for individuals or organizations.'
      )
      await expect(page.getByRole('link', { name: 'Request feedback access' })).toHaveAttribute(
        'href',
        'https://venturi.systems/contact/?intent=question'
      )
      await expect(page.getByRole('button', { name: /Google/i })).toBeEnabled()
      await expect(page.getByRole('button', { name: /GitHub/i })).toBeEnabled()
      await expect(page.getByLabel(/email/i)).toHaveCount(0)
      await expect(help).toBeHidden()
      for (const [width, height] of [
        [320, 900],
        [390, 900],
        [1280, 720],
        [1366, 768],
        [1440, 900],
      ]) {
        await page.setViewportSize({ width, height })
        await page.evaluate(() => document.fonts.ready.then(() => window.scrollTo(0, 0)))
        const intro = await page.getByTestId('portal-gate-access').boundingBox()
        const providers = await page
          .getByRole('region', { name: 'Sign in' })
          .getByRole('button')
          .all()
        const access = await page
          .getByRole('link', { name: 'Request feedback access' })
          .boundingBox()
        expect(providers).toHaveLength(2)
        const first = await providers[0].boundingBox()
        const last = await providers[1].boundingBox()
        expect(access!.height).toBeGreaterThanOrEqual(44)
        const before = first!.y - (intro!.y + intro!.height)
        const after = access!.y - (last!.y + last!.height)
        expect(before).toBeGreaterThanOrEqual(8)
        expect(before).toBeLessThanOrEqual(20)
        expect(after).toBeGreaterThanOrEqual(4)
        expect(after).toBeLessThanOrEqual(12)
        const fit = await page.evaluate(() => {
          const footer = document.querySelector('.venturi-footer')!
          return {
            width: innerWidth,
            height: innerHeight,
            documentWidth: document.documentElement.scrollWidth,
            documentHeight: document.documentElement.scrollHeight,
            footerBottom: footer.getBoundingClientRect().bottom,
            formBottom: document.querySelector('.portal-gate__signin')!.getBoundingClientRect()
              .bottom,
            footerGroups: Array.from(footer.querySelectorAll('.venturi-footer__nav section')).map(
              (group) => ({
                label: group.querySelector('h2')!.textContent,
                heading: group.querySelector('h2')!.getBoundingClientRect().toJSON(),
                links: Array.from(group.querySelectorAll('a')).map((link) =>
                  link.getBoundingClientRect().toJSON()
                ),
              })
            ),
            legalRow: Array.from(
              footer.querySelectorAll('.venturi-footer__legal li, .venturi-footer__source')
            ).map((element) => element.getBoundingClientRect().toJSON()),
            wrappedFooterText: Array.from(
              footer.querySelectorAll('h2, p, a, .venturi-footer__copyright')
            )
              .filter((element) => {
                if (!element.textContent?.trim()) return false
                const range = document.createRange()
                range.selectNodeContents(element)
                return (
                  new Set(Array.from(range.getClientRects()).map((rect) => Math.round(rect.top)))
                    .size > 1
                )
              })
              .map((element) => element.textContent),
            overflow: [
              document.documentElement,
              document.body,
              document.querySelector('.portal-gate--entry')!,
              footer,
            ].map((element) => getComputedStyle(element).overflowY),
            targets: Array.from(footer.querySelectorAll('a')).map((link) => ({
              text: link.textContent,
              width: link.getBoundingClientRect().width,
              height: link.getBoundingClientRect().height,
            })),
          }
        })
        fittedViewports.push(fit)
        expect(fit.documentWidth).toBeLessThanOrEqual(width)
        expect(fit.formBottom).toBeLessThanOrEqual(height)
        if (width >= 640) {
          expect(fit.documentHeight).toBeLessThanOrEqual(height)
          expect(fit.footerBottom).toBeLessThanOrEqual(height + 1)
        }
        if (width >= 1024) {
          const gaps = fit.legalRow
            .slice(1)
            .map((box, index) => box.left - fit.legalRow[index].right)
          expect(fit.legalRow).toHaveLength(7)
          expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThanOrEqual(1)
        }
        expect(Math.abs(fit.footerBottom - fit.documentHeight)).toBeLessThanOrEqual(1)
        expect(fit.wrappedFooterText).toEqual([])
        expect(fit.footerGroups.map((group) => group.label)).toEqual([
          'Product',
          'Resources',
          'Trust',
          'Connect',
        ])
        for (const group of fit.footerGroups) {
          expect(group.links).toHaveLength(3)
          expect(group.links[0].top).toBeGreaterThanOrEqual(group.heading.bottom)
          if (width < 640) {
            expect(new Set(group.links.map((link) => Math.round(link.top))).size).toBe(1)
          } else {
            expect(new Set(group.links.map((link) => Math.round(link.left))).size).toBe(1)
          }
        }
        expect(fit.overflow.some((value) => /hidden|clip/.test(value))).toBe(false)
        expect(fit.targets).toHaveLength(19)
        for (const target of fit.targets) {
          expect(target.width, target.text ?? '').toBeGreaterThanOrEqual(44)
          expect(target.height, target.text ?? '').toBeGreaterThanOrEqual(44)
        }
        for (const name of ['Product', 'Resources', 'Trust', 'Connect']) {
          await expect(
            page.getByRole('region', { name, exact: true }).getByRole('list')
          ).toHaveCount(1)
        }
        if ([390, 1440].includes(width)) {
          await testInfo.attach(`entry-social-${width}`, {
            body: await page.screenshot({ fullPage: true }),
            contentType: 'image/png',
          })
        }
      }
    } finally {
      // Setup may commit before a subprocess reports an error. Cleanup targets
      // only this fixture's credential IDs, and settings restore runs even if
      // credential cleanup fails.
      try {
        setEntrySocialProviders('remove')
      } finally {
        setPortalAuthMethods('restore')
      }
      await testInfo.attach('entry-shared-footer-viewport', {
        body: Buffer.from(JSON.stringify(fittedViewports)),
        contentType: 'application/json',
      })
    }
    // Public notices retain access to the exact build source without provider authentication.
    await expect(page.getByRole('link', { name: 'Software notices', exact: true })).toHaveAttribute(
      'href',
      '/software-notices'
    )
    await page.getByRole('link', { name: 'Software notices', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Software notices', exact: true })).toBeVisible()
    const source = await page
      .getByRole('link', { name: 'View the source for this version' })
      .getAttribute('href')
    expect(source).toMatch(
      /^https:\/\/github\.com\/venturi-systems\/quackback\/tree\/[0-9a-f]{7,40}$/
    )
    expect(process.env.GITHUB_SHA!.startsWith(source!.split('/').at(-1)!)).toBe(true)
    expect(source).toBe(entrySource)
    // REQ-FEEDBACK-AUTH-VIEWPORT: shared-footer targets must not intersect when
    // text spacing widens labels. Measure the real anchor boxes; page overflow
    // alone misses an intrinsic-width link extending into the adjacent group.
    const footerGeometry = []
    try {
      for (const width of [1024, 1280]) {
        await page.setViewportSize({ width, height: 900 })
        for (const stress of [false, true]) {
          const stressStyle = stress
            ? await page.addStyleTag({
                content: `
                  .venturi-footer * { line-height: 1.5 !important; letter-spacing: .12em !important; word-spacing: .16em !important; }
                  .venturi-footer p { margin-block-end: 2em !important; }
                `,
              })
            : undefined
          try {
            await page.evaluate(() => document.fonts.ready.then(() => undefined))
            const geometry = await page.evaluate(() => {
              const links = Array.from(document.querySelectorAll('.venturi-footer a')).map(
                (link) => {
                  const rect = link.getBoundingClientRect()
                  return {
                    text: link.textContent,
                    left: rect.left,
                    right: rect.right,
                    top: rect.top,
                    bottom: rect.bottom,
                    width: rect.width,
                    height: rect.height,
                  }
                }
              )
              const intersections = []
              for (let first = 0; first < links.length; first += 1) {
                for (let second = first + 1; second < links.length; second += 1) {
                  const a = links[first]
                  const b = links[second]
                  const width = Math.min(a.right, b.right) - Math.max(a.left, b.left)
                  const height = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
                  if (width > 1 && height > 1) {
                    intersections.push({ first: a.text, second: b.text, width, height })
                  }
                }
              }
              const legal = Array.from(
                document.querySelectorAll('.venturi-footer__legal a, .venturi-footer__source')
              ).map((link) => link.getBoundingClientRect())
              const legalGaps = legal.slice(1).map((box, index) => box.left - legal[index].right)
              return {
                links,
                intersections,
                legalGaps,
                documentWidth: document.documentElement.scrollWidth,
              }
            })
            footerGeometry.push({ width, stress, ...geometry })
            expect(geometry.documentWidth).toBeLessThanOrEqual(width)
            expect(geometry.links).toHaveLength(18)
            expect(geometry.intersections).toEqual([])
            // A zero-width gap makes stressed labels touch without intersecting.
            expect(geometry.legalGaps.length).toBeGreaterThan(0)
            expect(Math.min(...geometry.legalGaps)).toBeGreaterThanOrEqual(7.9)
            for (const link of geometry.links) {
              expect(link.width, link.text ?? '').toBeGreaterThanOrEqual(44)
              expect(link.height, link.text ?? '').toBeGreaterThanOrEqual(44)
            }
          } finally {
            await stressStyle?.evaluate((element) => {
              element.parentNode?.removeChild(element)
            })
          }
        }
      }
    } finally {
      await testInfo.attach('shared-footer-target-intersections', {
        body: Buffer.from(JSON.stringify(footerGeometry)),
        contentType: 'application/json',
      })
    }
  } finally {
    setPortalVisibility('public')
  }
})
