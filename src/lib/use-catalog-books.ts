"use client";

import { useCallback, useEffect, useState } from "react";
import { normalizeCatalogResponse, type CatalogBook } from "@/lib/catalog-types";

export function useCatalogBooks(bookIds: string[] = []) {
	const [books, setBooks] = useState<CatalogBook[]>([]);
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState("");
	const [attempt, setAttempt] = useState(0);
	const bookIdsKey = [...new Set(bookIds)].sort().join(",");

	useEffect(() => {
		const controller = new AbortController();
		void fetch("/api/books?limit=50&sort=title", { signal: controller.signal, cache: "no-store" })
			.then(async (response) => {
				if (!response.ok) throw new Error("Không thể tải thông tin sách.");
				return normalizeCatalogResponse(await response.json());
			})
			.then((result) => {
				const missingIds = bookIdsKey
					.split(",")
					.filter((id) => id && !result.data.some((book) => book.id === id));
				return Promise.all(missingIds.map(async (id) => {
					const response = await fetch(`/api/books/${encodeURIComponent(id)}`, {
						signal: controller.signal,
						cache: "no-store",
					});
					if (response.status === 404) return null;
					if (!response.ok) throw new Error("Không thể tải thông tin một số sách trong giỏ.");
					return response.json() as Promise<CatalogBook>;
				})).then((additionalBooks) => {
					setBooks([...result.data, ...additionalBooks.filter((book): book is CatalogBook => book !== null)]);
				});
			})
			.then(() => {
				setError("");
			})
			.catch((requestError: unknown) => {
				if (requestError instanceof Error && requestError.name === "AbortError") return;
				setError(requestError instanceof Error ? requestError.message : "Đã xảy ra lỗi khi tải sách.");
			})
			.finally(() => {
				if (!controller.signal.aborted) setLoading(false);
			});
		return () => controller.abort();
	}, [attempt, bookIdsKey]);

	const retry = useCallback(() => {
		setLoading(true);
		setError("");
		setAttempt((value) => value + 1);
	}, []);

	return { books, loading, error, retry };
}
