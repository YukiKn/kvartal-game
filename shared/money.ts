const numberFormat = new Intl.NumberFormat('uk-UA')

// Keep saved balances and game rules in their original units.
export const crownStep = 10
export const toCrowns = (amount: number) => amount * crownStep
export const fromCrowns = (amount: number) => amount / crownStep
export const formatUnits = (amount: number) => numberFormat.format(amount) + ' ₡'
export const money = (amount: number) => formatUnits(toCrowns(amount))

export function displayMoneyInText(text: string) {
  return text.replace(/(\d+(?:[ \u00a0\u202f]\d{3})*)\s*₡/g, (_match, amount: string) =>
    money(Number(amount.replace(/\s/g, ''))))
}
