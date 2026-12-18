import React from 'react';
import { requireNativeComponent, StyleSheet, View } from 'react-native';

const NativeAriaAvatarView = requireNativeComponent('AriaAvatarView');

/**
 * Native single-ExoPlayer + TextureView avatar stage:
 * - Index 0: Still.mp4, Index 1: Thinking.mp4, Index 2: Talking.mp4
 * - Zero decoder re-creation, zero black screen, seamless REPEAT_MODE_ONE looping.
 * - Pauses/unmounts in Background Mode.
 */
export default function AriaVideoStage({ state = 'still', isBackgroundMode = false }) {
  if (isBackgroundMode) {
    return <View style={styles.container} />;
  }

  return (
    <View style={styles.container} pointerEvents="none">
      <NativeAriaAvatarView
        style={styles.video}
        avatarState={state}
        backgroundPaused={isBackgroundMode}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: '#060A18',
  },
  video: {
    ...StyleSheet.absoluteFillObject,
  },
});
