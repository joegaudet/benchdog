import Helper from '@ember/component/helper'
import { service } from '@ember/service'
import type { BooleanKey } from '@benchdog-ts/client'

import type { AppFlags } from '../registry.ts'
import type BenchdogService from '../services/benchdog.ts'

interface Signature {
  Args: { Positional: [key: BooleanKey<AppFlags>] }
  Return: boolean
}

/** `{{#if (enabled "new-checkout")}}`: is a boolean flag on? */
export default class Enabled extends Helper<Signature> {
  @service declare benchdog: BenchdogService

  compute([key]: Signature['Args']['Positional']): boolean {
    return this.benchdog.enabled(key)
  }
}
