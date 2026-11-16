// Date and time picker (iPhone's own compact picker, dark).
import DateTimePicker from '@react-native-community/datetimepicker';
import { StyleSheet, Text, View } from 'react-native';

import { useBigText } from '@/components/ui';
import { EARLIEST } from '@/lib/model';

import { C, F } from '@/theme';

type Props = { label: string; value: number; onChange: (ms: number) => void; min?: number; max?: number };

export function TimeField({ label, value, onChange, min, max }: Props) {
  const big = useBigText();
  return (
    <View style={[st.row, big && st.stacked]}>
      <Text style={st.label}>{label}</Text>
      <DateTimePicker
        value={new Date(value)}
        mode="datetime"
        display="compact"
        themeVariant="dark"
        accentColor={C.text}
        minimumDate={new Date(Math.max(min ?? EARLIEST, EARLIEST))} // 42s: never before the first time a backup keeps
        maximumDate={max ? new Date(max) : undefined}
        onChange={(_, d) => d && onChange(d.getTime())}
        accessibilityLabel={label}
      />
    </View>
  );
}

const st = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 52 },
  stacked: { flexDirection: 'column', alignItems: 'flex-start', gap: 6, paddingVertical: 6 },
  label: { fontFamily: F.sans, fontSize: 17, lineHeight: 23, color: C.text },
});
