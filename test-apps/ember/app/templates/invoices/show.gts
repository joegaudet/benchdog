import type { TOC } from '@ember/component/template-only'

const Invoice: TOC<{ Args: { model: { id: string } } }> = <template>
  <h2>Invoice {{@model.id}}</h2>
</template>
export default Invoice
