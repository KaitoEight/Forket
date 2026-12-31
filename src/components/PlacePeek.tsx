import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet } from 'react-native';

import { PhotoViewer } from '@/components/PhotoViewer';
import { colors } from '@/constants/theme';
import { fetchPostsByPlace, type PlacePhoto } from '@/services/postService';

const MAX_PHOTOS = 12;

/** Hàng ảnh check-in của quán đang chọn (màn check-in). Quán chưa có ảnh thì không hiện gì */
export function PlacePeek({ placeId, name }: { placeId: string; name: string }) {
  const [loaded, setLoaded] = useState<{ placeId: string; photos: PlacePhoto[] } | null>(null);
  const [viewer, setViewer] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    fetchPostsByPlace(placeId, MAX_PHOTOS)
      .then((photos) => active && setLoaded({ placeId, photos }))
      .catch((e) => console.warn('Không tải được ảnh của quán:', e));
    return () => {
      active = false;
    };
  }, [placeId]);

  const photos = loaded?.placeId === placeId ? loaded.photos : [];
  if (photos.length === 0) return null;

  return (
    <>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.row}
        keyboardShouldPersistTaps="handled"
      >
        {photos.map((p, i) => (
          <Pressable
            key={p.id}
            style={({ pressed }) => [styles.photo, pressed && styles.pressed]}
            onPress={() => setViewer(i)}
            accessibilityRole="imagebutton"
            accessibilityLabel={`Ảnh ${i + 1} ở ${name}${p.dish ? `, ${p.dish}` : ''}`}
          >
            <Image source={{ uri: p.thumb_url ?? p.image_url }} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} />
          </Pressable>
        ))}
      </ScrollView>
      <PhotoViewer photos={photos} index={viewer} onClose={() => setViewer(null)} title={name} />
    </>
  );
}

const styles = StyleSheet.create({
  row: { paddingHorizontal: 16, gap: 8 },
  photo: { width: 64, height: 64, borderRadius: 14, overflow: 'hidden', backgroundColor: colors.caramelSoft },
  pressed: { opacity: 0.8 },
});
