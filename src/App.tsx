import { Hero } from './app/Hero'
import { Playground } from './app/Playground'
import { Results } from './app/Results'
import { Limits, PlugIn } from './app/Limits'

export default function App() {
  return (
    <main className="mx-auto max-w-[1100px] px-8 pb-10">
      <Hero />
      <Playground />
      <Results />
      <Limits />
      <PlugIn />
    </main>
  )
}
