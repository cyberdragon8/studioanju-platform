import "server-only";
import { Document, Image, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import type { ReactNode } from "react";
import type { PdfBranding, PdfImage } from "@/lib/documents/pdf-kit";
import { formatMoney } from "@/lib/pricing/money";
import { POA_LABEL } from "@/lib/pricing/poa";
import { copyLabels, leadTimeText, statusLabels, type ScheduleDoc, type ScheduleLine, type ScheduleTotals } from "./build";

export type SchedulePdfProps = {
  doc: ScheduleDoc;
  projectName: string;
  roomName: string | null;
  clientName: string | null;
  studioName: string;
  dateText: string;
  branding: PdfBranding;
  headingFont: string;
  images: Record<string, PdfImage | null>;
  // A title page before the schedule, with what it covers.
  cover?: boolean;
  // The schedule's own name when only one is included, such as "Lighting Schedule".
  scheduleTitle?: string | null;
};

const muted = "#5f574e";
const rule = "#ddd4c6";

const s = StyleSheet.create({
  page: { paddingTop: 44, paddingBottom: 60, paddingHorizontal: 40, fontFamily: "Helvetica", fontSize: 8, lineHeight: 1.35, color: "#1a1714" },
  logo: { height: 24, objectFit: "contain", objectPosition: "left", alignSelf: "flex-start", marginBottom: 26 },
  kicker: { fontSize: 8, letterSpacing: 2, textTransform: "uppercase", marginBottom: 8 },
  meta: { fontSize: 9.5, color: muted, marginBottom: 1.5 },
  roomHeading: { fontSize: 17, marginTop: 22, marginBottom: 6 },
  head: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: "#1a1714", paddingVertical: 4, fontFamily: "Helvetica-Bold", fontSize: 7.5 },
  row: { flexDirection: "row", borderBottomWidth: 0.6, borderBottomColor: rule, paddingVertical: 6, alignItems: "flex-start" },
  cell: { paddingRight: 6 },
  picture: { width: 50, height: 50, objectFit: "contain", backgroundColor: "#f6f2ec" },
  blank: { width: 50, height: 50, backgroundColor: "#f6f2ec" },
  bold: { fontFamily: "Helvetica-Bold" },
  small: { color: muted },
  right: { textAlign: "right" },
  roomTotal: { flexDirection: "row", paddingVertical: 5, fontFamily: "Helvetica-Bold" },
  totals: { marginTop: 22, alignSelf: "flex-end", width: 300, fontSize: 9.5 },
  totalRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 2.5 },
  note: { marginTop: 14, color: muted, fontSize: 8.5 },
  footer: { position: "absolute", bottom: 26, left: 40, right: 40, flexDirection: "row", justifyContent: "space-between", fontSize: 7.5, color: muted },
});

type Column = { key: string; label: string; width?: number; flex?: number; right?: boolean; render: (l: ScheduleLine) => ReactNode };

function columns(doc: ScheduleDoc): Column[] {
  const money = (cents: number | null) => (cents == null ? POA_LABEL : formatMoney(cents));
  const cols: Column[] = [
    { key: "picture", label: "", width: 58, render: () => null },
    {
      key: "item",
      label: "Item",
      flex: 1.5,
      render: (l) => (
        <>
          <Text style={s.bold}>{l.docCode ? `${l.docCode}  ${l.item}` : l.item}</Text>
          <Text>{l.product}</Text>
          {l.code ? <Text style={s.small}>Code {l.code}</Text> : null}
        </>
      ),
    },
  ];
  const has = (key: (typeof doc.columns)[number]) => doc.columns.includes(key);
  if (has("supplier")) cols.push({ key: "supplier", label: "Supplier", width: 72, render: (l) => <Text>{l.supplier ?? ""}</Text> });
  if (has("size")) cols.push({ key: "size", label: "Size", width: 72, render: (l) => <Text>{l.size ?? ""}</Text> });
  if (has("finish"))
    cols.push({
      key: "finish",
      label: "Materials and Finish",
      flex: 1.3,
      render: (l) => (
        <>
          {l.materials ? <Text>{l.materials}</Text> : null}
          {l.colour ? <Text style={s.small}>{l.colour}</Text> : null}
        </>
      ),
    });
  if (has("specs"))
    cols.push({
      key: "specs",
      label: "Specification",
      flex: 1.2,
      render: (l) => (
        <>
          {l.specs.map((spec) => (
            <Text key={spec}>{spec}</Text>
          ))}
        </>
      ),
    });
  cols.push({ key: "qty", label: "Qty", width: 28, right: true, render: (l) => <Text>{l.quantity}</Text> });
  if (doc.show.prices) {
    cols.push({ key: "each", label: "Each", width: 58, right: true, render: (l) => <Text>{money(l.unitSellCents)}</Text> }, { key: "total", label: "Total", width: 62, right: true, render: (l) => <Text>{money(l.totalSellCents)}</Text> });
  }
  if (doc.show.costs) {
    cols.push({ key: "cost", label: "Trade Cost", width: 60, right: true, render: (l) => <Text>{money(l.totalCostCents)}</Text> }, { key: "margin", label: "Margin ex GST", width: 60, right: true, render: (l) => <Text>{l.marginExGstCents == null ? "" : formatMoney(l.marginExGstCents)}</Text> });
  }
  if (has("lead")) cols.push({ key: "lead", label: "Lead Time", width: 48, render: (l) => <Text>{leadTimeText(l.leadTimeDays) ?? ""}</Text> });
  if (has("status")) cols.push({ key: "status", label: "Status", width: 48, render: (l) => <Text>{statusLabels[l.status]}</Text> });
  return cols;
}

const cellStyle = (c: Column) => ({ ...s.cell, ...(c.width ? { width: c.width } : { flex: c.flex ?? 1 }), ...(c.right ? s.right : {}) });

function RoomTotal({ doc, cols, totals, label }: { doc: ScheduleDoc; cols: Column[]; totals: ScheduleTotals; label: string }) {
  if (!doc.show.prices && !doc.show.costs) return null;
  const value = (key: string) => (key === "total" ? totals.sellCents : key === "cost" ? totals.costCents : key === "margin" ? totals.marginExGstCents : undefined);
  const firstMoney = cols.findIndex((c) => ["each", "total", "cost", "margin"].includes(c.key));
  return (
    <View style={s.roomTotal} wrap={false}>
      <Text style={{ flex: 1, paddingRight: 6 }}>{label}</Text>
      {cols.slice(firstMoney).map((c) => {
        const cents = value(c.key);
        return (
          <Text key={c.key} style={cellStyle(c)}>
            {cents == null ? "" : formatMoney(cents)}
          </Text>
        );
      })}
    </View>
  );
}

function ScheduleDocument(p: SchedulePdfProps) {
  const { doc } = p;
  const cols = columns(doc);
  const label = copyLabels[doc.copy];
  const whole = p.scheduleTitle ?? "Furniture and Finishes Schedule";
  const title = p.roomName ? `${p.roomName} ${p.scheduleTitle ?? "Schedule"}` : whole;
  const items = doc.rooms.reduce((n, r) => n + r.lines.length, 0);
  const footer = (
    <View style={s.footer} fixed>
      <Text>{p.clientName ? `Prepared by ${p.studioName} for ${p.clientName}` : `Prepared by ${p.studioName}`}</Text>
      <Text>{label}</Text>
      <Text render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
    </View>
  );
  return (
    <Document title={`${p.projectName}, ${title}, ${label}`} author={p.studioName}>
      {p.cover ? (
        <Page size="A4" orientation="landscape" style={{ ...s.page, paddingTop: 110 }}>
          {/* eslint-disable-next-line jsx-a11y/alt-text -- PDF image, not HTML */}
          {p.branding.logo ? <Image src={p.branding.logo} style={{ ...s.logo, height: 34, marginBottom: 70 }} /> : <Text style={{ fontFamily: p.headingFont, fontSize: 26, marginBottom: 70, color: p.branding.primaryColor }}>{p.studioName}</Text>}
          <Text style={{ ...s.kicker, fontSize: 9.5, color: p.branding.accentColor }}>
            {title}, {label}
          </Text>
          <Text style={{ fontFamily: p.headingFont, fontSize: 46, lineHeight: 1.05, marginBottom: 18, color: p.branding.primaryColor }}>{p.projectName}</Text>
          {p.clientName ? <Text style={{ ...s.meta, fontSize: 12 }}>Prepared for {p.clientName}</Text> : null}
          <Text style={{ ...s.meta, fontSize: 12 }}>{p.dateText}</Text>
          <View style={{ marginTop: 44, borderTopWidth: 0.6, borderTopColor: rule, paddingTop: 14, width: 340, fontSize: 10.5 }}>
            <View style={s.totalRow}>
              <Text style={s.small}>Rooms</Text>
              <Text>{doc.rooms.length}</Text>
            </View>
            <View style={s.totalRow}>
              <Text style={s.small}>Items</Text>
              <Text>{items}</Text>
            </View>
            {doc.show.prices && doc.rooms.length ? (
              <View style={s.totalRow}>
                <Text style={s.small}>{p.roomName ? "Room total including GST" : "Project total including GST"}</Text>
                <Text>{formatMoney(doc.totals.sellCents)}</Text>
              </View>
            ) : null}
          </View>
          {doc.rooms.length > 1 ? <Text style={{ ...s.note, width: 520, fontSize: 9.5 }}>{doc.rooms.map((r) => r.name).join(", ")}</Text> : null}
          {doc.copy === "studio" ? <Text style={s.note}>Studio Copy. Contains trade costs and margin. Not for clients.</Text> : null}
          {footer}
        </Page>
      ) : null}
      <Page size="A4" orientation="landscape" style={s.page}>
        {/* eslint-disable-next-line jsx-a11y/alt-text -- PDF image, not HTML */}
        {p.branding.logo ? <Image src={p.branding.logo} style={s.logo} /> : <Text style={{ fontFamily: p.headingFont, fontSize: 20, marginBottom: 26, color: p.branding.primaryColor }}>{p.studioName}</Text>}
        <Text style={{ ...s.kicker, color: p.branding.accentColor }}>
          {title}, {label}
        </Text>
        <Text style={{ fontFamily: p.headingFont, fontSize: 28, lineHeight: 1.1, marginBottom: 10, color: p.branding.primaryColor }}>{p.projectName}</Text>
        {p.clientName ? <Text style={s.meta}>Prepared for {p.clientName}</Text> : null}
        <Text style={s.meta}>{p.dateText}</Text>
        {doc.show.prices ? <Text style={s.meta}>Prices are in Australian dollars and include GST.</Text> : null}

        {doc.rooms.length === 0 ? <Text style={{ ...s.note, fontSize: 11 }}>Nothing has been selected yet.</Text> : null}

        {doc.rooms.map((room) => (
          <View key={room.id}>
            <Text style={{ ...s.roomHeading, fontFamily: p.headingFont, color: p.branding.primaryColor }} minPresenceAhead={90}>
              {room.name}
            </Text>
            <View style={s.head} wrap={false}>
              {cols.map((c) => (
                <Text key={c.key} style={cellStyle(c)}>
                  {c.label}
                </Text>
              ))}
            </View>
            {room.lines.map((line) => {
              const picture = p.images[line.productId];
              return (
                <View key={line.slotId} style={s.row} wrap={false}>
                  {cols.map((c) =>
                    c.key === "picture" ? (
                      <View key={c.key} style={cellStyle(c)}>
                        {/* eslint-disable-next-line jsx-a11y/alt-text -- PDF image, not HTML */}
                        {picture ? <Image src={picture} style={s.picture} /> : <View style={s.blank} />}
                      </View>
                    ) : (
                      <View key={c.key} style={cellStyle(c)}>
                        {c.render(line)}
                      </View>
                    ),
                  )}
                </View>
              );
            })}
            <RoomTotal doc={doc} cols={cols} totals={room.totals} label={`${room.name} total`} />
          </View>
        ))}

        {doc.rooms.length ? (
          <View style={s.totals} wrap={false}>
            {doc.show.prices ? (
              <>
                <View style={s.totalRow}>
                  <Text>Subtotal before GST</Text>
                  <Text>{formatMoney(doc.totals.sellExGstCents)}</Text>
                </View>
                <View style={s.totalRow}>
                  <Text>GST</Text>
                  <Text>{formatMoney(doc.totals.gstCents)}</Text>
                </View>
                <View style={{ ...s.totalRow, ...s.bold, borderTopWidth: 1, borderTopColor: "#1a1714", marginTop: 3, paddingTop: 5 }}>
                  <Text>{p.roomName ? "Room total including GST" : "Project total including GST"}</Text>
                  <Text>{formatMoney(doc.totals.sellCents)}</Text>
                </View>
              </>
            ) : null}
            {doc.show.costs ? (
              <>
                <View style={{ ...s.totalRow, marginTop: 8 }}>
                  <Text>Trade cost including GST</Text>
                  <Text>{formatMoney(doc.totals.costCents)}</Text>
                </View>
                <View style={s.totalRow}>
                  <Text>Margin before GST</Text>
                  <Text>{formatMoney(doc.totals.marginExGstCents)}</Text>
                </View>
              </>
            ) : null}
            <View style={s.totalRow}>
              <Text style={s.small}>Items</Text>
              <Text style={s.small}>{doc.totals.items}</Text>
            </View>
          </View>
        ) : null}
        {doc.show.prices && doc.totals.unpriced ? <Text style={s.note}>{doc.totals.unpriced === 1 ? "1 item is" : `${doc.totals.unpriced} items are`} {POA_LABEL} and not included in the totals.</Text> : null}
        {doc.copy === "studio" ? <Text style={s.note}>Studio Copy. Contains trade costs and margin. Not for clients.</Text> : null}
        {doc.copy === "trade" ? <Text style={s.note}>For builders and trades. Sizes are width by depth by height in millimetres. Confirm sizes on site before ordering or installing.</Text> : null}

        {footer}
      </Page>
    </Document>
  );
}

export function renderSchedulePdf(props: SchedulePdfProps): Promise<Buffer> {
  return renderToBuffer(<ScheduleDocument {...props} />);
}
