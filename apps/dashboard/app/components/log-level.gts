import type { TOC } from '@ember/component/template-only'
import type { LogRecord } from '@benchdog-ts/core'
import type { GridColumns } from '@ember-lattice/ember'

/** The OTel severity number of a log: the level column sorts on it (ERROR after WARN). */
const severity = (l: LogRecord) => l.severityNumber

/**
 * The level column of a log grid: it shows the name (`severityText`), and sorts on the OTel
 * severity number. Give it the `g` of the grid: `<LevelColumn @g={{g}} />`.
 */
const LevelColumn: TOC<{ Args: { g: Pick<GridColumns<LogRecord>, 'Column'> } }> = <template>
  <@g.Column @id="level" @label="Level" @value={{severity}} @sortable={{true}} @minSize={{80}}>
    <:cell as |c|>{{c.data.severityText}}</:cell>
  </@g.Column>
</template>

export default LevelColumn
