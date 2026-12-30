"""Finite static ordering for graphs with string nodes and list or tuple edges."""


class CycleError(ValueError):
    pass


class TopologicalSorter:
    def __init__(self, graph=None):
        self._counts = {}
        self._successors = {}
        self._started = False
        if graph is None:
            return
        if type(graph) is not dict:
            raise TypeError('expected a dict of string nodes and list or tuple predecessors')
        for node, predecessors in graph.items():
            self._add_node(node)
            if type(predecessors) not in (tuple, list):
                raise TypeError('expected list or tuple predecessors')
            for predecessor in predecessors:
                self._add_node(predecessor)
                self._counts[node] += 1
                self._successors[predecessor].append(node)

    def _add_node(self, node):
        if type(node) is not str:
            raise TypeError('expected a string node')
        if node not in self._counts:
            self._counts[node] = 0
            self._successors[node] = []

    def _cycle(self):
        seen = set()
        active = {}
        for start in self._successors:
            if start in seen:
                continue
            seen.add(start)
            active[start] = 0
            path = [start]
            offsets = [0]
            while path:
                node = path[-1]
                successors = self._successors[node]
                index = offsets[-1]
                if index == len(successors):
                    del active[path.pop()]
                    offsets.pop()
                    continue
                offsets[-1] += 1
                successor = successors[index]
                if successor in active:
                    return path[active[successor]:] + [successor]
                if successor not in seen:
                    seen.add(successor)
                    active[successor] = len(path)
                    path.append(successor)
                    offsets.append(0)
        return None

    def static_order(self):
        if self._started:
            raise ValueError('cannot prepare() after starting sort')
        cycle = self._cycle()
        if cycle is not None:
            raise CycleError('nodes are in a cycle', cycle)
        ready = [node for node, count in self._counts.items() if count == 0]
        while ready:
            self._started = True
            next_ready = []
            for node in ready:
                yield node
            for node in ready:
                for successor in self._successors[node]:
                    self._counts[successor] -= 1
                    if self._counts[successor] == 0:
                        next_ready.append(successor)
            ready = next_ready
