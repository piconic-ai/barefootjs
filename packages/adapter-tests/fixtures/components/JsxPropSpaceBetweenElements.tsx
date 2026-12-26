'use client'

// Test fixture: a space between two inline elements of a JSX-valued prop is
// part of the content, so the header reads "1 2".

function Card(props: { header?: any }) {
  return <p className="header">{props.header}</p>
}

export function JsxPropSpaceBetweenElements() {
  return <div><Card header={<><i>1</i> <i>2</i></>} /></div>
}
