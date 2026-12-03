// Every story as a test: it renders, and its play function passes.
import { jigStoryTests } from '@jig-ts/test'
import { harnessed } from '@jig-ts/harnessed'

jigStoryTests({
  stories: import.meta.glob('./**/*.story.gts', { eager: true }),
  plugins: [harnessed()],
})
