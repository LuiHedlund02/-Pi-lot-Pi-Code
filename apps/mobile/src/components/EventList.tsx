import { useEffect, useMemo, useRef, useState } from "react";
import {
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
  type ListRenderItemInfo,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import type { RenderedEvent } from "../state/session-state";
import { colors, layout, spacing, type } from "../theme/tokens";

interface EventListProps {
  events: RenderedEvent[];
}

const STICK_THRESHOLD = 80;

function isRenderable(event: RenderedEvent): boolean {
  return event.kind !== "cost";
}

export function EventList({ events }: EventListProps) {
  const listRef = useRef<FlatList<RenderedEvent>>(null);
  const [stickToBottom, setStickToBottom] = useState(true);
  const [hasNewBelow, setHasNewBelow] = useState(false);

  const visibleEvents = useMemo(() => events.filter(isRenderable), [events]);

  useEffect(() => {
    if (visibleEvents.length === 0) {
      setHasNewBelow(false);
      return;
    }
    if (stickToBottom) {
      setHasNewBelow(false);
      requestAnimationFrame(() => {
        listRef.current?.scrollToEnd({ animated: true });
      });
    } else {
      setHasNewBelow(true);
    }
  }, [visibleEvents.length, stickToBottom]);

  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
    const distanceFromBottom = contentSize.height - (contentOffset.y + layoutMeasurement.height);
    const nowSticky = distanceFromBottom < STICK_THRESHOLD;
    setStickToBottom(nowSticky);
    if (nowSticky) {
      setHasNewBelow(false);
    }
  };

  const jumpToBottom = () => {
    setStickToBottom(true);
    setHasNewBelow(false);
    requestAnimationFrame(() => {
      listRef.current?.scrollToEnd({ animated: true });
    });
  };

  const renderItem = ({ item }: ListRenderItemInfo<RenderedEvent>) => {
    switch (item.kind) {
      case "assistant_message":
        return (
          <View style={styles.assistantWrap}>
            <Text selectable style={styles.assistantText}>
              {item.text}
            </Text>
          </View>
        );
      case "tool": {
        const arrow = item.text.startsWith("←") ? "←" : "→";
        const stripped = item.text.replace(/^[→←]\s?/u, "");
        return (
          <View style={styles.toolWrap}>
            <View style={styles.toolBorder} />
            <View style={styles.toolBody}>
              <Text style={styles.toolText} selectable>
                <Text style={styles.toolArrow}>{arrow} </Text>
                <Text style={styles.toolName}>{stripped}</Text>
              </Text>
            </View>
          </View>
        );
      }
      case "error":
        return (
          <View style={styles.errorWrap}>
            <View style={styles.errorBorder} />
            <View style={styles.errorBody}>
              <Text selectable style={styles.errorText}>
                {item.text}
              </Text>
            </View>
          </View>
        );
      case "status":
        return (
          <View style={styles.statusWrap}>
            <Text style={styles.statusText}>{item.text}</Text>
          </View>
        );
      case "system":
        return (
          <View style={styles.statusWrap}>
            <Text style={styles.systemText}>{item.text}</Text>
          </View>
        );
      case "cost":
        return null;
      default:
        return null;
    }
  };

  return (
    <View style={styles.host}>
      <FlatList
        ref={listRef}
        contentContainerStyle={
          visibleEvents.length === 0 ? styles.emptyContent : styles.content
        }
        data={visibleEvents}
        keyExtractor={(item) => item.id}
        onContentSizeChange={() => {
          if (stickToBottom) {
            listRef.current?.scrollToEnd({ animated: false });
          }
        }}
        onScroll={onScroll}
        renderItem={renderItem}
        scrollEventThrottle={16}
        showsVerticalScrollIndicator={false}
        ListEmptyComponent={
          <View style={styles.emptyState}>
            <Text style={styles.emptyTitle}>Awaiting first event</Text>
            <Text style={styles.emptyHint}>
              When the desktop session streams a turn, you&apos;ll see it land here in real time.
            </Text>
          </View>
        }
      />
      {hasNewBelow && !stickToBottom ? (
        <Pressable
          accessibilityLabel="Jump to latest events"
          accessibilityRole="button"
          onPress={jumpToBottom}
          style={({ pressed }) => [styles.newPill, pressed && styles.newPillPressed]}
        >
          <Text style={styles.newPillText}>↓ New events</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  host: {
    flex: 1,
    backgroundColor: colors.background.primary,
  },
  content: {
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.lg,
    paddingBottom: spacing.xxl,
  },
  emptyContent: {
    flexGrow: 1,
    justifyContent: "center",
    paddingHorizontal: spacing.xl,
  },
  // assistant_message
  assistantWrap: {
    paddingTop: spacing.sm,
    paddingBottom: spacing.md,
  },
  assistantText: {
    ...type.body,
    color: colors.text.primary,
  },
  // tool
  toolWrap: {
    flexDirection: "row",
    marginLeft: spacing.lg,
    paddingVertical: spacing.xs,
  },
  toolBorder: {
    width: 2,
    alignSelf: "stretch",
    backgroundColor: colors.border.default,
    marginRight: spacing.md,
  },
  toolBody: {
    flex: 1,
    paddingVertical: 2,
  },
  toolText: {
    ...type.mono,
    color: colors.text.secondary,
  },
  toolArrow: {
    color: colors.accent.primary,
  },
  toolName: {
    color: colors.text.primary,
  },
  // error
  errorWrap: {
    flexDirection: "row",
    paddingVertical: spacing.sm,
  },
  errorBorder: {
    width: 2,
    alignSelf: "stretch",
    backgroundColor: colors.status.danger,
    marginRight: spacing.md,
  },
  errorBody: {
    flex: 1,
    paddingVertical: 2,
  },
  errorText: {
    ...type.body,
    color: colors.status.danger,
  },
  // status / system
  statusWrap: {
    alignItems: "center",
    paddingBottom: spacing.lg,
  },
  statusText: {
    ...type.micro,
    color: colors.text.tertiary,
  },
  systemText: {
    ...type.micro,
    color: colors.text.tertiary,
  },
  // empty state
  emptyState: {
    alignItems: "flex-start",
    gap: spacing.sm,
  },
  emptyTitle: {
    ...type.title,
    color: colors.text.primary,
  },
  emptyHint: {
    ...type.subtle,
    color: colors.text.secondary,
  },
  // new events pill
  newPill: {
    position: "absolute",
    bottom: spacing.lg,
    alignSelf: "center",
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: layout.minTapTarget / 2,
    backgroundColor: colors.background.tertiary,
    borderWidth: layout.hairline,
    borderColor: colors.border.default,
  },
  newPillPressed: {
    opacity: 0.6,
  },
  newPillText: {
    ...type.subtle,
    color: colors.text.primary,
    fontWeight: "600",
  },
});
