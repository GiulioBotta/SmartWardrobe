import { test as base } from '@playwright/test';

// Every login lands on Oggi, which asks the AI for proposals on a day without any. That would
// spend quota and write into the real wardrobe, so by default nothing is proposed. A route added
// by a test comes before this one.
export const test = base.extend({
  page: async ({ page }, use) => {
    await page.route('**/api/v1/outfits/suggest-options', (route) => route.fulfill({ json: [] }));
    await use(page);
  },
});
export { expect, type Page, type Route } from '@playwright/test';
