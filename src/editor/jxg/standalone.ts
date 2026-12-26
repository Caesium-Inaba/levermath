import { mountJxgEditor } from './editor-ui'

const root = document.getElementById('jxg-app')
if (root) {
  mountJxgEditor(root, { embedded: false })
}
