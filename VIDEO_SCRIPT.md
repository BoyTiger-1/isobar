# Isobar: demo video script (about 2 minutes 30)

Record at 1440×900 in a browser at the live demo or `npm run dev`. Every number below is what the app shows on the public data; if you change a setting, read the number on screen instead.

| Time | On screen | Say |
|---|---|---|
| 0:00 | Landing page. Let the band fly in, then drag the timeline at the bottom to September 2008. | "When you open an investing account you're shown a range: in a typical month, this portfolio moves between this and that. This is 52 years of a 60/40 portfolio. The thin pipe is that textbook range. The red marks are months that landed outside it." |
| 0:20 | Scroll to the September 2008 scene, then the counts table. | "In September 2008 the textbook said the next month would land between about −3.7% and +5.2%. It lost 18%. Across 48 portfolios, a range that promises 90% held 86% of months, and only 64% in recessions. That is exactly when people decide whether to sell." |
| 0:40 | Click "Plan savings" in the top bar. Type 20000, choose "2 years". | "Most people don't think in ranges. They think: I have this much, and I need it on a date. So type that in." |
| 0:50 | Point at the five beams, then the percentages on the right. | "Every trading day since 1962 is a start date. Each beam is where the money ended, brighter where more start dates landed. On the right: how often it came out with less buying power than it went in." |
| 1:05 | Toggle "in dollars on paper", then back to "after inflation". Point at Cash. | "Cash never lost a dollar. After inflation, held for two years, it lost buying power 40% of the time. The planner says that out loud, and it also says how thin the evidence is: there are only a few dozen separate periods like this in the data." |
| 1:20 | Click "Balanced", scroll to the six crises. | "Pick a mix and live through six real crises. Twenty thousand dollars put into a 60/40 mix the day before the 2008 window fell to about $13,900 in today's money and took three years to come back. Then print it, or send the link to someone." |
| 1:40 | Workspace, Forecast tab, 60/40. Hover the luminous band and the bar on the right. | "For next month, Isobar forecasts volatility with GARCH, HAR and gradient-boosted trees, then builds the range with conformal prediction, using only data available on each day. Here's the range in dollars on your amount." |
| 1:55 | Report card tab. | "And it's audited the same way: in recessions the textbook range held 62% of months for this portfolio. Isobar's held 88%. Every model and method is scored, including the ones that lost." |
| 2:05 | Decision lab tab; move "Trading cost". | "Can you trade on it? Holding less when the forecast is stormy cut drawdowns on all 48 portfolios, but after counting every setting you try, the extra return isn't proven. The app says 'Not proven.'" |
| 2:20 | Check a range tab; edit −12 to −8. | "And if someone showed you a range, type it in and see how often history broke it." |
| 2:28 | Back to the landing. | "Isobar. Risk ranges, audited. It runs entirely in your browser, and it never tells you what to buy." |

Notes
- Do not claim users, pilots or testimonials; there are none.
- If you mention model results, use the 48-portfolio numbers in README.md (86% / 64% textbook, 90% / 89% Isobar).
- The 2008 figures in the first scene come from `app/public/data/hero.json` (60/40, start 11 September 2008).
