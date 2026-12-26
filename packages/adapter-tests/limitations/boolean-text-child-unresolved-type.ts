import { defineLimitation } from '../src/limitations'

export default defineLimitation({
  kind: 'silent',
  title: 'Boolean of a type the compiler does not read, as a text child',
  given:
    "a boolean read as a text child through a type the compiler does not resolve: a value of a `Record<string, boolean>` (`{props.cfg.flags.on}`), a member of an `any` value, or a member of a utility type (`Readonly<Cfg>`, `Pick<Cfg, 'on'>`), an indexed access type (`Root['cfg']`) or a generic type (`Box<boolean>`)",
  expected: 'the child renders nothing, as a boolean child does',
  actual: 'renders the boolean as text: `true` / `false`, or `1` / `0`',
  fixtures: ['boolean-text-child-unresolved-type'],
})
