// Test-only access to the current Vite session across menu changes and retries.

/** Append a getter to the development entry module without rewriting game logic. */
export async function openLiveGame(page) {
  await page.route('**/src/main.ts*', async (route) => {
    const response = await route.fetch()
    const body =
      (await response.text()) +
      '\nObject.defineProperty(window,"liveGame",{get:()=>game, configurable:true})\n'
    await route.fulfill({ response, body })
  })
  await page.goto(process.env.GAME_URL ?? 'http://localhost:5181')
}
