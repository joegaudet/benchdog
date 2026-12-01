import Helper from '@ember/component/helper'
import { service } from '@ember/service'
import type { ValueOf } from '@benchdog-ts/client'

import type { AppFlags } from '../registry.ts'
import type BenchdogService from '../services/benchdog.ts'

type Key = keyof AppFlags & string

interface Signature {
  Args: { Positional: [key: Key, defaultValue: ValueOf<AppFlags[Key]>] }
  Return: ValueOf<AppFlags[Key]>
}

/** `{{flagValue "theme" "classic"}}`: the value of a flag, or the default. */
export default class FlagValue extends Helper<Signature> {
  @service declare benchdog: BenchdogService

  compute([key, defaultValue]: Signature['Args']['Positional']) {
    return this.benchdog.value(key, defaultValue)
  }
}
