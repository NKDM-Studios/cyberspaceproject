# Node language

In **Design → Text**, paste this into an empty draft and choose **Save privately**.

```xml
<node name="Night studio" form="crystal" color="#315e9d">
  <service name="Enter the studio" to="#studio"/>
  <repeat count="8" on="ring" r="4">
    <ball r="0.2" color="#91c5ee"/>
  </repeat>
  <place id="studio" name="Studio" size="24">
    <text value="Touch the lamp" at="0 2 0" width="8"/>
    <box id="lamp" size="1 1 1" color="#7abec7">
      <on event="touch">
        <set color="#ffcb76"/>
        <say value="Light on"/>
      </on>
    </box>
  </place>
</node>
```

- One `<node>` holds all parts. Attributes are quoted, text goes into `value`, `&` is written as `&amp;`.
- One unit is the core radius. `at="x y z"`: positive y is up. `turn`: degrees. `to="#studio"` leads to the room with that `id`.
- Only known elements and actions are accepted. A description never contains scripts.

| Attribute | What visitors receive |
| --- | --- |
| `show="all"` | The part and its public children (default) |
| `show="me"` | Nothing |
| `show="hint"` | Of a service or room, only that it exists |
| `visible="no"` | The part, hidden at the start |

Limits: 64,000 bytes, 1,500 elements, 24 files; per scene 4,000 drawn and 400 active parts. [Parser](../src/viewer/lang.mjs), test: `node tools/test-lang.mjs`.
